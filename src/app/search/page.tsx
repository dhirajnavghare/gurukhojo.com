"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Bookmark,
  CheckCircle2,
  GitCompareArrows,
  MapPin,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { fetchSearchData, searchTutors } from "@/lib/api";
import {
  formatClassType,
  formatTeachingMode,
  type AreaPublic,
  type SubjectHierarchyFull,
  type TeachingMode,
  type TutorCard,
} from "@/lib/types";
import { StatusBadge } from "@/components/StatusBadge";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";
import { RequirementModal } from "@/components/RequirementModal";
import { AutocompleteSelect, type AutocompleteOption } from "@/components/AutocompleteSelect";

type SortKey = "SCORE" | "RESPONSE" | "DISTANCE" | "EXPERIENCE";
const SHORTLIST_KEY = "gk_shortlist_ids_v1";

export default function SearchPage() {
  const [categories, setCategories] = useState<SubjectHierarchyFull[]>([]);
  const [areas, setAreas] = useState<AreaPublic[]>([]);
  const [catId, setCatId] = useState("");
  const [boardId, setBoardId] = useState("");
  const [levelId, setLevelId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [cityId, setCityId] = useState("");
  const [areaId, setAreaId] = useState("");
  const [mode, setMode] = useState<TeachingMode | "">("");
  const [keyword, setKeyword] = useState("");
  const [debouncedKeyword, setDebouncedKeyword] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("SCORE");
  const [availableOnly, setAvailableOnly] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [results, setResults] = useState<TutorCard[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [source, setSource] = useState<"api" | "demo">("api");
  const [searchError, setSearchError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);
  const [reqModalOpen, setReqModalOpen] = useState(false);
  const [reqTutorName, setReqTutorName] = useState<string | undefined>(undefined);
  const [shortlist, setShortlist] = useState<string[]>([]);
  const [shortlistSnapshots, setShortlistSnapshots] = useState<Record<string, TutorCard>>({});
  const [compareOpen, setCompareOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const searchReqSeqRef = useRef(0);

  const handleDetectLocation = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setSearchError("Location access is not supported in this browser — pick an area manually.");
      return;
    }
    setLocating(true);
    setSearchError(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const res = await fetch(
            `/api/v1/search/nearest-area?lat=${encodeURIComponent(pos.coords.latitude)}&lng=${encodeURIComponent(pos.coords.longitude)}`
          );
          const body = await res.json().catch(() => null);
          if (!res.ok || !body?.area?.id) {
            setSearchError(body?.message || "Could not match a nearby service area.");
            return;
          }
          if (body.area.city_id) setCityId(String(body.area.city_id));
          setAreaId(String(body.area.id));
        } catch {
          setSearchError("Could not detect your nearest service area right now.");
        } finally {
          setLocating(false);
        }
      },
      () => {
        setLocating(false);
        setSearchError("Location permission denied — please select an area from the dropdown.");
      },
      { timeout: 8000 }
    );
  };

  useEffect(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const qParam = sp.get("q");
      const catParam = sp.get("category_id");
      const boardParam = sp.get("board_id");
      const subjParam = sp.get("subject_id");
      const lvlParam = sp.get("level_id");
      const cityParam = sp.get("city_id");
      const areaParam = sp.get("area_id");
      const modeParam = sp.get("mode");
      const sortParam = sp.get("sort");
      const availParam = sp.get("available");
      if (qParam) {
        setKeyword(qParam);
        setDebouncedKeyword(qParam);
      }
      if (catParam) setCatId(catParam);
      if (boardParam) setBoardId(boardParam);
      if (subjParam) setSubjectId(subjParam);
      if (lvlParam) setLevelId(lvlParam);
      if (cityParam) setCityId(cityParam);
      if (areaParam) setAreaId(areaParam);
      if (modeParam === "ONLINE" || modeParam === "OFFLINE" || modeParam === "BOTH") {
        setMode(modeParam);
      }
      if (
        sortParam === "SCORE" ||
        sortParam === "RESPONSE" ||
        sortParam === "DISTANCE" ||
        sortParam === "EXPERIENCE"
      ) {
        setSortBy(sortParam);
      }
      if (availParam === "1") setAvailableOnly(true);
    } catch {
      // ignore
    }
    setHydrated(true);
    fetchSearchData()
      .then(({ data, source: src }) => {
        setCategories(data.categories);
        setAreas(data.areas);
        setSource(src);
      })
      .catch(() => {
        setSearchError("Could not load subject and area filters. Please refresh and try again.");
      });
    try {
      const raw = localStorage.getItem(SHORTLIST_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setShortlist(parsed.filter((x): x is string => typeof x === "string").slice(0, 3));
        }
      }
      const snapRaw = localStorage.getItem(`${SHORTLIST_KEY}_cards`);
      if (snapRaw) {
        const parsedSnaps: unknown = JSON.parse(snapRaw);
        if (parsedSnaps && typeof parsedSnaps === "object" && !Array.isArray(parsedSnaps)) {
          const validSnaps: Record<string, TutorCard> = {};
          for (const [k, v] of Object.entries(parsedSnaps as Record<string, unknown>)) {
            if (
              v &&
              typeof v === "object" &&
              typeof (v as TutorCard).id === "string" &&
              typeof (v as TutorCard).full_name === "string" &&
              Array.isArray((v as TutorCard).subjects) &&
              Array.isArray((v as TutorCard).service_areas) &&
              typeof (v as TutorCard).composite_score === "number"
            ) {
              validSnaps[k] = v as TutorCard;
            }
          }
          setShortlistSnapshots(validSnaps);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!compareOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCompareOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [compareOpen]);

  const toggleShortlist = (id: string, tutor?: TutorCard) => {
    setShortlist((prev) => {
      const next = prev.includes(id)
        ? prev.filter((x) => x !== id)
        : prev.length >= 3
        ? [...prev.slice(1), id]
        : [...prev, id];
      try {
        localStorage.setItem(SHORTLIST_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      setShortlistSnapshots((snaps) => {
        const updated: Record<string, TutorCard> = {};
        for (const keepId of next) {
          if (keepId === id && tutor) updated[keepId] = tutor;
          else if (snaps[keepId]) updated[keepId] = snaps[keepId];
        }
        try {
          localStorage.setItem(`${SHORTLIST_KEY}_cards`, JSON.stringify(updated));
        } catch {
          // ignore
        }
        return updated;
      });
      return next;
    });
  };

  const categoryOptions = useMemo<AutocompleteOption[]>(
    () =>
      categories.map((c) => ({
        value: c.id,
        label: c.name,
        subtitle: `${c.boards.length} ${c.boards.length === 1 ? "board" : "boards"}`,
      })),
    [categories]
  );

  // Lookup maps so picking a Board / Level / Subject directly auto-fills its ancestors
  const hierarchyLookup = useMemo(() => {
    const boardToCat = new Map<string, string>();
    const levelToParent = new Map<string, { catId: string; boardId: string }>();
    const subjectToParent = new Map<string, { catId: string; boardId: string; levelId: string }>();
    for (const cat of categories) {
      for (const board of cat.boards) {
        boardToCat.set(board.id, cat.id);
        for (const lvl of board.levels) {
          levelToParent.set(lvl.id, { catId: cat.id, boardId: board.id });
          for (const subj of lvl.subjects) {
            subjectToParent.set(subj.id, { catId: cat.id, boardId: board.id, levelId: lvl.id });
          }
        }
      }
    }
    return { boardToCat, levelToParent, subjectToParent };
  }, [categories]);

  const boardOptions = useMemo<AutocompleteOption[]>(() => {
    const out: AutocompleteOption[] = [];
    for (const cat of categories) {
      if (catId && cat.id !== catId) continue;
      for (const board of cat.boards) {
        out.push({
          value: board.id,
          label: board.name,
          subtitle: catId ? undefined : cat.name,
        });
      }
    }
    return out;
  }, [categories, catId]);

  const levelOptions = useMemo<AutocompleteOption[]>(() => {
    const out: AutocompleteOption[] = [];
    for (const cat of categories) {
      if (catId && cat.id !== catId) continue;
      for (const board of cat.boards) {
        if (boardId && board.id !== boardId) continue;
        for (const lvl of board.levels) {
          out.push({
            value: lvl.id,
            label: lvl.name,
            subtitle: boardId ? undefined : `${board.name} · ${cat.name}`,
          });
        }
      }
    }
    return out;
  }, [categories, catId, boardId]);

  const subjectOptions = useMemo<AutocompleteOption[]>(() => {
    const out: AutocompleteOption[] = [];
    for (const cat of categories) {
      if (catId && cat.id !== catId) continue;
      for (const board of cat.boards) {
        if (boardId && board.id !== boardId) continue;
        for (const lvl of board.levels) {
          if (levelId && lvl.id !== levelId) continue;
          for (const subj of lvl.subjects) {
            out.push({
              value: subj.id,
              label: subj.name,
              subtitle: levelId ? undefined : `${lvl.name} · ${board.name}`,
            });
          }
        }
      }
    }
    return out;
  }, [categories, catId, boardId, levelId]);

  const sortOptions = useMemo<AutocompleteOption[]>(
    () => [
      { value: "SCORE", label: "Sort: Best Match" },
      { value: "RESPONSE", label: "Sort: Fastest Replies" },
      {
        value: "DISTANCE",
        label: "Sort: Nearest Area",
        subtitle: areaId ? undefined : "Select an area to rank by distance",
      },
      { value: "EXPERIENCE", label: "Sort: Most Experienced" },
    ],
    [areaId]
  );

  const modeOptions: AutocompleteOption[] = [
    { value: "OFFLINE", label: "At Home / In-Person" },
    { value: "ONLINE", label: "Online" },
    { value: "BOTH", label: "Home & Online" },
  ];

  const cityOptions = useMemo<AutocompleteOption[]>(() => {
    const map = new Map<string, { name: string; count: number }>();
    for (const a of areas) {
      const name = a.city_name || "City";
      const prev = map.get(a.city_id);
      if (prev) prev.count += 1;
      else map.set(a.city_id, { name, count: 1 });
    }
    return Array.from(map.entries())
      .map(([id, info]) => ({
        value: id,
        label: info.name,
        subtitle: `${info.count} ${info.count === 1 ? "area" : "areas"}`,
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [areas]);

  const filteredAreaOptions = useMemo<AutocompleteOption[]>(() => {
    if (!cityId) return [];
    return areas
      .filter((a) => a.city_id === cityId)
      .map((a) => ({ value: a.id, label: a.name }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [areas, cityId]);

  // Back-infer parent hierarchy from URL params (?subject_id=, ?level_id=, ?board_id=)
  useEffect(() => {
    if (categories.length === 0) return;
    if (subjectId) {
      const p = hierarchyLookup.subjectToParent.get(subjectId);
      if (p) {
        if (!levelId) setLevelId(p.levelId);
        if (!boardId) setBoardId(p.boardId);
        if (!catId) setCatId(p.catId);
      }
    } else if (levelId) {
      const p = hierarchyLookup.levelToParent.get(levelId);
      if (p) {
        if (!boardId) setBoardId(p.boardId);
        if (!catId) setCatId(p.catId);
      }
    } else if (boardId) {
      const c = hierarchyLookup.boardToCat.get(boardId);
      if (c && !catId) setCatId(c);
    }
  }, [categories, hierarchyLookup, subjectId, levelId, boardId, catId]);

  // If user landed with ?area_id=... without ?city_id=..., infer its city once areas load
  useEffect(() => {
    if (!areaId || cityId || areas.length === 0) return;
    const hit = areas.find((a) => a.id === areaId);
    if (hit?.city_id) setCityId(hit.city_id);
  }, [areaId, cityId, areas]);

  // Debounce keyword query for server-side SQL filtering
  useEffect(() => {
    const t = setTimeout(() => setDebouncedKeyword(keyword), 250);
    return () => clearTimeout(t);
  }, [keyword]);

  // Keep browser URL in sync so Refresh / Back preserve every filter
  useEffect(() => {
    if (!hydrated || typeof window === "undefined") return;
    const qs = new URLSearchParams();
    if (keyword.trim()) qs.set("q", keyword.trim());
    if (catId) qs.set("category_id", catId);
    if (boardId) qs.set("board_id", boardId);
    if (levelId) qs.set("level_id", levelId);
    if (subjectId) qs.set("subject_id", subjectId);
    if (cityId) qs.set("city_id", cityId);
    if (areaId) qs.set("area_id", areaId);
    if (mode) qs.set("mode", mode);
    if (sortBy !== "SCORE") qs.set("sort", sortBy);
    if (availableOnly) qs.set("available", "1");
    const nextUrl = qs.toString() ? `/search?${qs.toString()}` : "/search";
    window.history.replaceState(null, "", nextUrl);
  }, [hydrated, keyword, catId, boardId, levelId, subjectId, cityId, areaId, mode, sortBy, availableOnly]);

  useEffect(() => {
    if (!hydrated) return;
    const reqId = ++searchReqSeqRef.current;
    setLoading(true);
    setSearchError(null);
    searchTutors({
      category_id: catId || undefined,
      board_id: boardId || undefined,
      subject_id: subjectId || undefined,
      level_id: levelId || undefined,
      city_id: cityId || undefined,
      area_id: areaId || undefined,
      mode,
      q: debouncedKeyword.trim() || undefined,
      sort: sortBy === "SCORE" ? "BEST" : sortBy,
      available_only: availableOnly || undefined,
    })
      .then(({ data, source: src }) => {
        if (searchReqSeqRef.current !== reqId) return;
        setResults(data.tutors);
        setNextCursor(data.next_cursor ?? null);
        setSource(src);
      })
      .catch(() => {
        if (searchReqSeqRef.current !== reqId) return;
        setResults([]);
        setNextCursor(null);
        setSearchError("Unable to load tutors right now. Please try again in a moment.");
      })
      .finally(() => {
        if (searchReqSeqRef.current === reqId) setLoading(false);
      });
  }, [hydrated, catId, boardId, subjectId, levelId, cityId, areaId, mode, debouncedKeyword, sortBy, availableOnly]);

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore) return;
    const reqId = searchReqSeqRef.current;
    setLoadingMore(true);
    try {
      const { data, source: src } = await searchTutors({
        category_id: catId || undefined,
        board_id: boardId || undefined,
        subject_id: subjectId || undefined,
        level_id: levelId || undefined,
        city_id: cityId || undefined,
        area_id: areaId || undefined,
        mode,
        q: debouncedKeyword.trim() || undefined,
        sort: sortBy === "SCORE" ? "BEST" : sortBy,
        available_only: availableOnly || undefined,
        cursor: nextCursor,
      });
      if (searchReqSeqRef.current !== reqId) return;
      setResults((prev) => {
        const seen = new Set(prev.map((t) => t.id));
        return [...prev, ...data.tutors.filter((t) => !seen.has(t.id))];
      });
      setNextCursor(data.next_cursor ?? null);
      setSource(src);
    } catch {
      if (searchReqSeqRef.current === reqId) {
        setSearchError("Could not load more tutors right now. Please try again.");
      }
    } finally {
      if (searchReqSeqRef.current === reqId) setLoadingMore(false);
    }
  };

  const displayedResults = useMemo(() => {
    const rawQ = keyword.trim().toLowerCase();
    const aliasMap: Record<string, string> = {
      maths: "math",
      sci: "science",
      phy: "physics",
      chem: "chemistry",
      bio: "biology",
      eng: "english",
      sst: "social",
      cs: "computer",
    };
    const q = aliasMap[rawQ] ?? rawQ;
    return results
      .filter((t) => {
        if (availableOnly && t.availability_status !== "AVAILABLE") return false;
        if (!q) return true;
        return (
          t.full_name.toLowerCase().includes(q) ||
          t.stream.toLowerCase().includes(q) ||
          t.bio.toLowerCase().includes(q) ||
          t.service_areas.some((a) => a.toLowerCase().includes(q)) ||
          t.subjects.some((s) => s.subject_name.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        if (sortBy === "RESPONSE") return b.response_rate - a.response_rate;
        if (sortBy === "EXPERIENCE") return b.years_experience - a.years_experience;
        if (sortBy === "DISTANCE") {
          return (a.distance_km ?? 999) - (b.distance_km ?? 999);
        }
        return b.composite_score - a.composite_score;
      });
  }, [results, keyword, sortBy, availableOnly]);

  const shortlistedTutors = useMemo(() => {
    const byId = new Map<string, TutorCard>();
    for (const t of results) byId.set(t.id, t);
    return shortlist
      .map((id) => byId.get(id) ?? shortlistSnapshots[id])
      .filter((t): t is TutorCard => Boolean(t));
  }, [results, shortlist, shortlistSnapshots]);

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; clear: () => void }> = [];
    if (keyword.trim()) chips.push({ key: "q", label: `"${keyword.trim()}"`, clear: () => { setKeyword(""); setDebouncedKeyword(""); } });
    if (catId) chips.push({ key: "cat", label: categoryOptions.find((o) => o.value === catId)?.label || "Category", clear: () => { setCatId(""); setBoardId(""); setLevelId(""); setSubjectId(""); } });
    if (boardId) chips.push({ key: "board", label: boardOptions.find((o) => o.value === boardId)?.label || "Board", clear: () => { setBoardId(""); setLevelId(""); setSubjectId(""); } });
    if (levelId) chips.push({ key: "lvl", label: levelOptions.find((o) => o.value === levelId)?.label || "Level", clear: () => { setLevelId(""); setSubjectId(""); } });
    if (subjectId) chips.push({ key: "sub", label: subjectOptions.find((o) => o.value === subjectId)?.label || "Subject", clear: () => setSubjectId("") });
    if (cityId) chips.push({ key: "city", label: cityOptions.find((o) => o.value === cityId)?.label || "City", clear: () => { setCityId(""); setAreaId(""); } });
    if (areaId) chips.push({ key: "area", label: filteredAreaOptions.find((o) => o.value === areaId)?.label || "Area", clear: () => setAreaId("") });
    if (mode) chips.push({ key: "mode", label: formatTeachingMode(mode), clear: () => setMode("") });
    if (availableOnly) chips.push({ key: "avail", label: "Available Only", clear: () => setAvailableOnly(false) });
    return chips;
  }, [keyword, catId, boardId, levelId, subjectId, cityId, areaId, mode, availableOnly, categoryOptions, boardOptions, levelOptions, subjectOptions, cityOptions, filteredAreaOptions]);

  const resetFilters = () => {
    setCatId("");
    setBoardId("");
    setLevelId("");
    setSubjectId("");
    setCityId("");
    setAreaId("");
    setMode("");
    setKeyword("");
    setDebouncedKeyword("");
    setAvailableOnly(false);
    setSortBy("SCORE");
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Find Local Tutors"
        description="Browse platform-reviewed tutors with no login required. Compare up to 3 shortlisted tutors in your browser."
        breadcrumbs={[{ label: "Home", href: "/" }, { label: "Find Tutors" }]}
        badge={source === "demo" ? <StatusBadge variant="amber">Preview Data</StatusBadge> : undefined}
        actions={
          <>
            {shortlist.length > 0 && (
              <button
                type="button"
                onClick={() => setCompareOpen(true)}
                className="gk-btn-outline text-xs"
              >
                <GitCompareArrows className="w-3.5 h-3.5 text-[var(--brand)]" />
                Compare ({shortlist.length}/3)
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setReqTutorName(undefined);
                setReqModalOpen(true);
              }}
              className="gk-btn-primary text-xs"
            >
              <Send className="w-3.5 h-3.5" />
              Post Your Requirement
            </button>
          </>
        }
      />

      {searchError && (
        <div role="alert" className="rounded-xl bg-[var(--amber-light)] border border-[var(--amber)]/30 px-4 py-3 text-sm text-[var(--dark3)] font-medium">
          {searchError}
        </div>
      )}

      {/* Filters */}
      <div className="gk-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--dark3)]">
            <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--brand)]" />
            Search &amp; Filter Tutors
          </div>
          <div className="flex items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--dark3)] cursor-pointer">
              <input
                type="checkbox"
                checked={availableOnly}
                onChange={(e) => setAvailableOnly(e.target.checked)}
                className="accent-[var(--brand)]"
              />
              Available Only
            </label>
            <button
              type="button"
              onClick={() => setMoreFiltersOpen((v) => !v)}
              aria-expanded={moreFiltersOpen}
              className="sm:hidden py-1.5 px-1 text-xs font-semibold text-[var(--dark3)] underline cursor-pointer"
            >
              {moreFiltersOpen ? "Fewer filters" : "More filters"}
            </button>
            {activeFilterChips.length > 0 && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer"
              >
                Clear All
              </button>
            )}
          </div>
        </div>

        {/* Keyword + Sort Row */}
        <div className="grid sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2 relative">
            <Search className="w-4 h-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              className={`gk-input text-sm pl-9 ${keyword ? "pr-9" : ""}`}
              placeholder="Search name, subject, or area..."
              aria-label="Search tutors by keyword"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
            {keyword && (
              <button
                type="button"
                aria-label="Clear keyword search"
                onClick={() => {
                  setKeyword("");
                  setDebouncedKeyword("");
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md inline-flex items-center justify-center text-[var(--muted)] hover:text-[var(--dark)] hover:bg-[var(--surface2)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <AutocompleteSelect
            id="search-sort"
            ariaLabel="Sort tutors"
            clearable={false}
            value={sortBy}
            options={sortOptions}
            placeholder="Sort: Best Match"
            onChange={(val) => setSortBy((val as SortKey) || "SCORE")}
          />
        </div>

        {/* Location (City -> Area) + Mode */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor="search-city" className="text-xs font-semibold text-[var(--mid)] block mb-1">
              City
            </label>
            <AutocompleteSelect
              id="search-city"
              ariaLabel="City"
              value={cityId}
              options={cityOptions}
              placeholder="All Cities"
              emptyText="No active cities"
              onChange={(val) => {
                setCityId(val);
                setAreaId("");
              }}
            />
          </div>
          <div>
            <label htmlFor="search-area" className="text-xs font-semibold text-[var(--mid)] block mb-1">
              Area / Locality
            </label>
            <AutocompleteSelect
              id="search-area"
              ariaLabel="Area or Locality"
              disabled={!cityId}
              value={areaId}
              options={filteredAreaOptions}
              placeholder={cityId ? "All Areas in selected city" : "Select a city first"}
              emptyText="No areas found in this city"
              onChange={(val) => setAreaId(val)}
            />
          </div>
          <div>
            <label htmlFor="search-mode" className="text-xs font-semibold text-[var(--mid)] block mb-1">
              Class Mode
            </label>
            <AutocompleteSelect
              id="search-mode"
              ariaLabel="Class Mode"
              value={mode}
              options={modeOptions}
              placeholder="Any Mode"
              onChange={(val) => setMode((val as TeachingMode) || "")}
            />
          </div>
        </div>

        {/* 4-tier Hierarchy (always visible on sm+; toggleable on narrow phones) */}
        <div className={`${moreFiltersOpen ? "grid" : "hidden sm:grid"} grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3`}>
          <div>
            <label htmlFor="search-category" className="text-xs font-semibold text-[var(--mid)] block mb-1">
              Category
            </label>
            <AutocompleteSelect
              id="search-category"
              ariaLabel="Category"
              value={catId}
              options={categoryOptions}
              placeholder="All Categories"
              emptyText="No matching categories"
              onChange={(val) => {
                setCatId(val);
                setBoardId("");
                setLevelId("");
                setSubjectId("");
              }}
            />
          </div>
          <div>
            <label htmlFor="search-board" className="text-xs font-semibold text-[var(--mid)] block mb-1">
              Board / Exam
            </label>
            <AutocompleteSelect
              id="search-board"
              ariaLabel="Board / Exam"
              value={boardId}
              options={boardOptions}
              placeholder="All Boards"
              emptyText="No matching boards"
              onChange={(val) => {
                setBoardId(val);
                setLevelId("");
                setSubjectId("");
                if (val && !catId) {
                  const parentCat = hierarchyLookup.boardToCat.get(val);
                  if (parentCat) setCatId(parentCat);
                }
              }}
            />
          </div>
          <div>
            <label htmlFor="search-level" className="text-xs font-semibold text-[var(--mid)] block mb-1">
              Class / Level
            </label>
            <AutocompleteSelect
              id="search-level"
              ariaLabel="Class / Level"
              value={levelId}
              options={levelOptions}
              placeholder="All Levels"
              emptyText="No matching levels"
              onChange={(val) => {
                setLevelId(val);
                setSubjectId("");
                if (val) {
                  const p = hierarchyLookup.levelToParent.get(val);
                  if (p) {
                    if (!catId) setCatId(p.catId);
                    if (!boardId) setBoardId(p.boardId);
                  }
                }
              }}
            />
          </div>
          <div>
            <label htmlFor="search-subject" className="text-xs font-semibold text-[var(--mid)] block mb-1">
              Subject
            </label>
            <AutocompleteSelect
              id="search-subject"
              ariaLabel="Subject"
              value={subjectId}
              options={subjectOptions}
              placeholder="All Subjects"
              emptyText="No matching subjects"
              onChange={(val) => {
                setSubjectId(val);
                if (val) {
                  const p = hierarchyLookup.subjectToParent.get(val);
                  if (p) {
                    setCatId(p.catId);
                    setBoardId(p.boardId);
                    setLevelId(p.levelId);
                  }
                }
              }}
            />
          </div>
        </div>

        {activeFilterChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[var(--border)]">
            <span className="text-xs font-semibold text-[var(--mid)]">Active:</span>
            {activeFilterChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.clear}
                aria-label={`Remove filter ${chip.label}`}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--brand-pale)] border border-[var(--brand)]/25 text-xs font-semibold text-[var(--brand)] hover:bg-[var(--brand-light)] cursor-pointer"
              >
                {chip.label}
                <X className="w-3 h-3" />
              </button>
            ))}
          </div>
        )}

        <div className="text-xs text-[var(--mid)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[var(--green)] shrink-0" />
            Your exact location is never shared. Tutors are ordered by reply speed, acceptance rate, distance, and profile detail.
          </div>
          <button
            type="button"
            disabled={locating}
            onClick={handleDetectLocation}
            className="inline-flex items-center gap-1 py-1.5 text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer disabled:opacity-50"
          >
            <MapPin className="w-3.5 h-3.5" />
            {locating ? "Detecting nearest area…" : "Use my location"}
          </button>
        </div>
      </div>

      {/* Results */}
      {loading ? (
        <div role="status" className="grid md:grid-cols-2 gap-4">
          <span className="sr-only">Searching tutors…</span>
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="gk-card p-5 space-y-3 animate-pulse">
              <div className="h-5 w-44 rounded bg-[var(--surface2)]" />
              <div className="h-3.5 w-64 max-w-full rounded bg-[var(--surface2)]" />
              <div className="h-12 rounded bg-[var(--surface2)]" />
              <div className="flex gap-2">
                <div className="h-9 flex-1 rounded-lg bg-[var(--surface2)]" />
                <div className="h-9 flex-1 rounded-lg bg-[var(--surface2)]" />
              </div>
            </div>
          ))}
        </div>
      ) : displayedResults.length === 0 ? (
        <EmptyState
          icon={<Search className="w-5 h-5" />}
          title="No tutors matched those filters"
          description="Try removing a filter or post your tuition requirement so eligible local tutors can respond."
          action={
            <>
              <button type="button" onClick={resetFilters} className="gk-btn-outline">
                Reset Filters
              </button>
              <button
                type="button"
                onClick={() => {
                  setReqTutorName(undefined);
                  setReqModalOpen(true);
                }}
                className="gk-btn-primary"
              >
                Post Your Requirement
              </button>
            </>
          }
        />
      ) : (
        <div className="space-y-3">
          <div className="text-xs font-semibold text-[var(--mid)]">
            Showing {displayedResults.length} tutor{displayedResults.length === 1 ? "" : "s"}
          </div>
          <div className="grid md:grid-cols-2 gap-4">
            {displayedResults.map((t) => {
              const saved = shortlist.includes(t.id);
              return (
                <div key={t.id} className="gk-card gk-card-interactive p-5 flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <Link
                          href={`/tutors/${encodeURIComponent(t.id)}`}
                          className="text-base font-bold text-[var(--dark)] hover:text-[var(--brand)]"
                        >
                          {t.full_name}
                        </Link>
                        <StatusBadge variant="green">
                          <CheckCircle2 className="w-3 h-3" /> Verified
                        </StatusBadge>
                        {t.availability_status === "BUSY" && (
                          <StatusBadge variant="amber">Busy Right Now</StatusBadge>
                        )}
                        {t.response_penalty_active && (
                          <StatusBadge variant="red">Slow Replies</StatusBadge>
                        )}
                      </div>
                      <div className="mt-0.5 text-xs text-[var(--mid)]">
                        {t.stream} · {t.years_experience} yrs exp · {formatTeachingMode(t.teaching_mode)} · {formatClassType(t.class_type)}
                      </div>
                    </div>
                    <div className="flex items-start gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleShortlist(t.id, t)}
                        aria-label={saved ? `Remove ${t.full_name} from compare` : `Shortlist ${t.full_name} to compare`}
                        title={saved ? "Shortlisted (click to remove)" : "Add to compare (max 3)"}
                        className={`p-2 rounded-lg border transition-colors cursor-pointer ${
                          saved
                            ? "bg-[var(--brand-light)] text-[var(--brand)] border-[var(--brand)]/30"
                            : "bg-transparent text-[var(--mid)] border-[var(--border)] hover:border-[var(--brand)]"
                        }`}
                      >
                        <Bookmark className={`w-4 h-4 ${saved ? "fill-current" : ""}`} />
                      </button>
                      <div className="text-right">
                        <div className="text-lg font-extrabold text-[var(--brand)]">
                          {t.composite_score.toFixed(1)}
                        </div>
                        <div className="text-[11px] font-semibold text-[var(--mid)]">
                          Match
                        </div>
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-[var(--dark3)] leading-relaxed line-clamp-2">
                    {t.bio}
                  </p>

                  <div className="flex flex-wrap gap-1.5">
                    {t.subjects.map((s, idx) => (
                      <span
                        key={`${t.id}-${idx}`}
                        className="px-2 py-0.5 rounded-md bg-[var(--surface)] border border-[var(--border)] text-[11px] font-medium text-[var(--dark3)]"
                      >
                        {s.subject_name} · {s.level_name}
                      </span>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5 text-xs text-[var(--mid)]">
                    <MapPin className="w-3.5 h-3.5 shrink-0 text-[var(--brand)]" />
                    <span>{t.service_areas.join(", ")}</span>
                    {t.distance_km !== null && (
                      <span className="ml-auto font-medium text-[var(--dark3)] whitespace-nowrap shrink-0">
                        ~{t.distance_km} km
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--border)] text-center">
                    <div>
                      <div className="text-xs font-bold text-[var(--dark)]">
                        {t.response_rate}%
                      </div>
                      <div className="text-[11px] text-[var(--mid)]">Replies on Time</div>
                    </div>
                    <div>
                      <div className="text-xs font-bold text-[var(--dark)]">
                        {t.acceptance_rate}%
                      </div>
                      <div className="text-[11px] text-[var(--mid)]">Accepted</div>
                    </div>
                    <div>
                      <div className="text-xs font-bold text-[var(--dark)]">
                        {t.profile_completeness}%
                      </div>
                      <div className="text-[11px] text-[var(--mid)]">Profile</div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <Link href={`/tutors/${encodeURIComponent(t.id)}`} className="gk-btn-outline flex-1 text-xs py-2">
                      View Profile
                    </Link>
                    <button
                      type="button"
                      onClick={() => {
                        setReqTutorName(t.full_name);
                        setReqModalOpen(true);
                      }}
                      className="gk-btn-primary flex-1 text-xs py-2"
                    >
                      {t.availability_status === "BUSY"
                        ? "Send Request Nearby"
                        : "Request Tutor"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          {nextCursor && (
            <div className="pt-2 text-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void handleLoadMore()}
                className="gk-btn-outline text-xs px-6"
              >
                {loadingMore ? "Loading more tutors…" : "Load More Tutors"}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Side-by-Side Compare Modal */}
      {compareOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="compare-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="gk-card w-full max-w-4xl max-h-[90vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <div>
                <h2 id="compare-modal-title" className="text-base font-bold text-[var(--dark)]">
                  Compare Shortlisted Tutors ({shortlistedTutors.length})
                </h2>
                <p className="text-xs text-[var(--mid)]">
                  Saved locally in your browser — zero account required.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCompareOpen(false)}
                aria-label="Close comparison"
                className="p-1.5 rounded-lg hover:bg-[var(--surface2)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {shortlistedTutors.length === 0 ? (
              <div className="p-6 text-center text-xs text-[var(--mid)]">
                Shortlist tutors with the bookmark icon to compare them here.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[var(--surface)] border-b border-[var(--border)]">
                    <tr>
                      <th className="py-2.5 px-3 text-[var(--mid)]">Metric</th>
                      {shortlistedTutors.map((t) => (
                        <th key={t.id} className="py-2.5 px-3 font-bold text-[var(--dark)]">
                          <div className="flex items-center justify-between gap-2">
                            <span>{t.full_name}</span>
                            <button
                              type="button"
                              onClick={() => toggleShortlist(t.id)}
                              className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center rounded text-[var(--muted)] hover:text-[var(--red)] hover:bg-[var(--red-light)] cursor-pointer"
                              aria-label={`Remove ${t.full_name}`}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    <tr><td className="py-2 px-3 font-semibold">Match Score</td>{shortlistedTutors.map((t) => <td key={t.id} className="py-2 px-3 font-bold text-[var(--brand)]">{t.composite_score.toFixed(1)}</td>)}</tr>
                    <tr><td className="py-2 px-3 font-semibold">Replies on Time</td>{shortlistedTutors.map((t) => <td key={t.id} className="py-2 px-3">{t.response_rate}%</td>)}</tr>
                    <tr><td className="py-2 px-3 font-semibold">Requests Accepted</td>{shortlistedTutors.map((t) => <td key={t.id} className="py-2 px-3">{t.acceptance_rate}%</td>)}</tr>
                    <tr><td className="py-2 px-3 font-semibold">Experience</td>{shortlistedTutors.map((t) => <td key={t.id} className="py-2 px-3">{t.years_experience} yrs</td>)}</tr>
                    <tr><td className="py-2 px-3 font-semibold">Distance</td>{shortlistedTutors.map((t) => <td key={t.id} className="py-2 px-3">{t.distance_km !== null ? `~${t.distance_km} km` : "—"}</td>)}</tr>
                    <tr><td className="py-2 px-3 font-semibold">Mode / Class</td>{shortlistedTutors.map((t) => <td key={t.id} className="py-2 px-3">{formatTeachingMode(t.teaching_mode)} · {formatClassType(t.class_type)}</td>)}</tr>
                    <tr><td className="py-2 px-3 font-semibold">Availability</td>{shortlistedTutors.map((t) => <td key={t.id} className="py-2 px-3">{t.availability_status === "BUSY" ? "Busy Right Now" : "Available"}</td>)}</tr>
                    <tr><td className="py-2 px-3 font-semibold">Areas Covered</td>{shortlistedTutors.map((t) => <td key={t.id} className="py-2 px-3">{t.service_areas.join(", ")}</td>)}</tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      <RequirementModal
        open={reqModalOpen}
        onClose={() => setReqModalOpen(false)}
        preselectedTutorName={reqTutorName}
        defaultSubjectId={subjectId}
        defaultLevelId={levelId}
        defaultCityId={cityId}
        defaultAreaId={areaId}
        defaultMode={mode}
      />
    </div>
  );
}
