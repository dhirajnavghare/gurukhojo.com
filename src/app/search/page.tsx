"use client";

import React, { useEffect, useMemo, useState } from "react";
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
import { RequirementModal } from "@/components/RequirementModal";

type SortKey = "SCORE" | "RESPONSE" | "DISTANCE" | "EXPERIENCE";
const SHORTLIST_KEY = "gk_shortlist_ids_v1";

export default function SearchPage() {
  const [categories, setCategories] = useState<SubjectHierarchyFull[]>([]);
  const [areas, setAreas] = useState<AreaPublic[]>([]);
  const [catId, setCatId] = useState("");
  const [boardId, setBoardId] = useState("");
  const [levelId, setLevelId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [areaId, setAreaId] = useState("");
  const [mode, setMode] = useState<TeachingMode | "">("");
  const [keyword, setKeyword] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("SCORE");
  const [availableOnly, setAvailableOnly] = useState(false);
  const [results, setResults] = useState<TutorCard[]>([]);
  const [source, setSource] = useState<"api" | "demo">("demo");
  const [searchError, setSearchError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reqModalOpen, setReqModalOpen] = useState(false);
  const [reqTutorName, setReqTutorName] = useState<string | undefined>(undefined);
  const [shortlist, setShortlist] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [locating, setLocating] = useState(false);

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
      const subjParam = sp.get("subject_id");
      const lvlParam = sp.get("level_id");
      const areaParam = sp.get("area_id");
      const modeParam = sp.get("mode");
      if (qParam) setKeyword(qParam);
      if (subjParam) setSubjectId(subjParam);
      if (lvlParam) setLevelId(lvlParam);
      if (areaParam) setAreaId(areaParam);
      if (modeParam === "ONLINE" || modeParam === "OFFLINE" || modeParam === "BOTH") {
        setMode(modeParam);
      }
    } catch {
      // ignore
    }
    fetchSearchData()
      .then(({ data, source: src }) => {
        setCategories(data.categories);
        setAreas(data.areas);
        setSource(src);
      })
      .catch(() => {});
    try {
      const raw = localStorage.getItem(SHORTLIST_KEY);
      if (raw) setShortlist(JSON.parse(raw));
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

  const toggleShortlist = (id: string) => {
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
      return next;
    });
  };

  const boards = useMemo(
    () => categories.find((c) => c.id === catId)?.boards ?? [],
    [categories, catId]
  );
  const levels = useMemo(
    () => boards.find((b) => b.id === boardId)?.levels ?? [],
    [boards, boardId]
  );
  const subjects = useMemo(
    () => levels.find((l) => l.id === levelId)?.subjects ?? [],
    [levels, levelId]
  );

  useEffect(() => {
    setLoading(true);
    setSearchError(null);
    searchTutors({
      subject_id: subjectId || undefined,
      level_id: levelId || undefined,
      area_id: areaId || undefined,
      mode,
    })
      .then(({ data, source: src }) => {
        setResults(data.tutors);
        setSource(src);
      })
      .catch(() => {
        setResults([]);
        setSearchError("Unable to load tutors right now. Please try again in a moment.");
      })
      .finally(() => setLoading(false));
  }, [subjectId, levelId, areaId, mode]);

  const displayedResults = useMemo(() => {
    const q = keyword.trim().toLowerCase();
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

  const shortlistedTutors = useMemo(
    () => results.filter((t) => shortlist.includes(t.id)),
    [results, shortlist]
  );

  const resetFilters = () => {
    setCatId("");
    setBoardId("");
    setLevelId("");
    setSubjectId("");
    setAreaId("");
    setMode("");
    setKeyword("");
    setAvailableOnly(false);
    setSortBy("SCORE");
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--dark)]">
            Find Local Tutors
          </h1>
          <p className="text-sm text-[var(--mid)]">
            Browse platform-reviewed tutors with no login required. Compare up to 3 shortlisted tutors in your browser.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {searchError && (
            <div role="alert" className="w-full sm:w-auto rounded-lg bg-[var(--amber-light)] border border-[var(--amber)]/30 px-3 py-1.5 text-xs text-[var(--dark3)] font-medium">
              {searchError}
            </div>
          )}
          {source === "demo" && (
            <StatusBadge variant="amber">Preview Data</StatusBadge>
          )}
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
        </div>
      </div>

      {/* Filters */}
      <div className="gk-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--dark3)]">
            <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--brand)]" />
            Search &amp; Filter Tutors
          </div>
          <div className="flex items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--dark3)] cursor-pointer">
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
              onClick={resetFilters}
              className="text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer"
            >
              Clear All
            </button>
          </div>
        </div>

        {/* Keyword + Sort Row */}
        <div className="grid sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2 relative">
            <Search className="w-4 h-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              className="gk-input text-sm pl-9"
              placeholder="Search by tutor name, subject, keyword, or area..."
              aria-label="Search tutors by keyword"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
          </div>
          <select
            className="gk-input text-sm"
            aria-label="Sort tutors"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
          >
            <option value="SCORE">Sort: Best Match</option>
            <option value="RESPONSE">Sort: Fastest Replies</option>
            <option value="DISTANCE">Sort: Nearest Area</option>
            <option value="EXPERIENCE">Sort: Most Experienced</option>
          </select>
        </div>

        {/* 4-tier Hierarchy + Area + Mode */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <select
            className="gk-input text-xs"
            aria-label="Filter by category"
            value={catId}
            onChange={(e) => {
              setCatId(e.target.value);
              setBoardId("");
              setLevelId("");
              setSubjectId("");
            }}
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            className="gk-input text-xs"
            aria-label="Filter by board"
            value={boardId}
            disabled={!catId}
            onChange={(e) => {
              setBoardId(e.target.value);
              setLevelId("");
              setSubjectId("");
            }}
          >
            <option value="">All Boards</option>
            {boards.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>

          <select
            className="gk-input text-xs"
            aria-label="Filter by level"
            value={levelId}
            disabled={!boardId}
            onChange={(e) => {
              setLevelId(e.target.value);
              setSubjectId("");
            }}
          >
            <option value="">All Levels</option>
            {levels.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>

          <select
            className="gk-input text-xs"
            aria-label="Filter by subject"
            value={subjectId}
            disabled={!levelId}
            onChange={(e) => setSubjectId(e.target.value)}
          >
            <option value="">All Subjects</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <select
            className="gk-input text-xs"
            aria-label="Filter by area"
            value={areaId}
            onChange={(e) => setAreaId(e.target.value)}
          >
            <option value="">All Areas</option>
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} — {a.city_name}
              </option>
            ))}
          </select>

          <select
            className="gk-input text-xs"
            aria-label="Filter by teaching mode"
            value={mode}
            onChange={(e) => setMode(e.target.value as TeachingMode | "")}
          >
            <option value="">Any Mode</option>
            <option value="OFFLINE">At Home / In-Person</option>
            <option value="ONLINE">Online</option>
            <option value="BOTH">Home &amp; Online</option>
          </select>
        </div>

        <div className="text-xs text-[var(--mid)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[var(--green)] shrink-0" />
            Your exact location is never shared. Tutors are ordered by reply speed, acceptance rate, distance, and profile detail.
          </div>
          <button
            type="button"
            disabled={locating}
            onClick={handleDetectLocation}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer disabled:opacity-50"
          >
            <MapPin className="w-3.5 h-3.5" />
            {locating ? "Detecting nearest area…" : "Use my location"}
          </button>
        </div>
      </div>

      {/* Results */}
      {loading ? (
        <div className="gk-card p-10 text-center text-sm text-[var(--mid)]">
          Searching tutors…
        </div>
      ) : displayedResults.length === 0 ? (
        <div className="gk-card p-10 text-center space-y-3">
          <Search className="w-8 h-8 mx-auto text-[var(--muted)]" />
          <h2 className="text-base font-bold text-[var(--dark)]">
            No tutors matched those filters
          </h2>
          <p className="text-xs text-[var(--mid)] max-w-md mx-auto">
            Try clearing filters or post your requirement so the platform can review and route it.
          </p>
          <div className="flex justify-center gap-2">
            <button type="button" onClick={resetFilters} className="gk-btn-outline text-xs">
              Reset Filters
            </button>
            <button
              type="button"
              onClick={() => {
                setReqTutorName(undefined);
                setReqModalOpen(true);
              }}
              className="gk-btn-primary text-xs"
            >
              Post Your Requirement
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="text-xs font-semibold text-[var(--mid)]">
            Showing {displayedResults.length} tutor{displayedResults.length === 1 ? "" : "s"}
          </div>
          <div className="grid md:grid-cols-2 gap-4">
            {displayedResults.map((t) => {
              const saved = shortlist.includes(t.id);
              return (
                <div key={t.id} className="gk-card p-5 flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <Link
                          href={`/tutors/${t.id}`}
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
                        onClick={() => toggleShortlist(t.id)}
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
                      <span className="ml-auto font-medium text-[var(--dark3)]">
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
                    <Link href={`/tutors/${t.id}`} className="gk-btn-outline flex-1 text-xs py-2">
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
                              className="text-[var(--muted)] hover:text-[var(--red)] cursor-pointer"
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
      />
    </div>
  );
}
