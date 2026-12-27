"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowRight,
  Atom,
  BookOpen,
  Calculator,
  CheckCircle2,
  ChevronDown,
  FlaskConical,
  Languages,
  Leaf,
  Lock,
  MapPin,
  Search,
  Send,
  ShieldCheck,
  UserCheck,
  Users,
} from "lucide-react";
import { fetchSearchData, searchTutors } from "@/lib/api";
import { AutocompleteSelect, type AutocompleteOption } from "@/components/AutocompleteSelect";
import type { AreaPublic, SubjectHierarchyFull, TutorCard } from "@/lib/types";

const CORE_SUBJECTS = [
  {
    name: "Mathematics",
    desc: "Class 1–12 · CBSE, ICSE & Maharashtra State Board",
    icon: Calculator,
  },
  {
    name: "Science",
    desc: "Class 5–10 · Concept building & board exam prep",
    icon: FlaskConical,
  },
  {
    name: "English",
    desc: "Grammar, reading comprehension & board writing skills",
    icon: Languages,
  },
  {
    name: "Physics",
    desc: "Class 11–12 · Numericals, mechanics & board practicals",
    icon: Atom,
  },
  {
    name: "Chemistry",
    desc: "Class 11–12 · Organic, inorganic & physical chemistry",
    icon: BookOpen,
  },
  {
    name: "Biology",
    desc: "Class 9–12 · Botany, zoology & NCERT mastery",
    icon: Leaf,
  },
];

const STUDENT_STEPS = [
  {
    step: "1. Browse Anonymously",
    body: "Filter tutors by subject, board, class, and area with no account required. Shortlist up to 3 tutors in your browser.",
    icon: Search,
  },
  {
    step: "2. Post Request via One-Time Code",
    body: "Verify your email or mobile number (based on active platform channels) only when you are ready to send a request. Students under 18 include parent/guardian verification consent.",
    icon: Send,
  },
  {
    step: "3. Connect After Acceptance",
    body: "Your contact details stay hidden until a tutor accepts your request within the response window — preventing spam calls.",
    icon: ShieldCheck,
  },
];

const TUTOR_STEPS = [
  {
    step: "1. Register with One-Time Code",
    body: "Create your tutor profile with subjects, boards, preferred Nagpur or Amravati localities, and home/online teaching mode.",
    icon: UserCheck,
  },
  {
    step: "2. Complete Platform Review",
    body: "Submit qualification documents for your subjects. Only profiles approved during onboarding review appear in public search.",
    icon: CheckCircle2,
  },
  {
    step: "3. Receive Matched Enquiries",
    body: "Respond to local student enquiries within the active response window. Set busy hours anytime and agree tuition fees directly with families.",
    icon: Users,
  },
];

const FAQS = [
  {
    q: 'What does "Verified Tutor" mean on GuruKhojo?',
    a: "It means our team reviewed the tutor's submitted qualification documents and onboarding details before listing them. It is a platform review — not a government accreditation or police background check.",
  },
  {
    q: "When is my contact information shared with a tutor?",
    a: "Your phone number and email address are never shown in public search. When you submit a requirement, the matched tutor sees only the subject, class, area, timing, and budget. Your contact details are revealed only after that tutor formally accepts the request.",
  },
  {
    q: "Do I need an account to search for tutors?",
    a: "No. Browsing, filtering, and shortlisting up to 3 tutors work without signing in. One-time verification (via email or mobile OTP, depending on active channels) is asked only when you submit a tuition requirement.",
  },
  {
    q: "How are tuition fees handled?",
    a: "GuruKhojo does not collect tuition fees or charge pay-to-play coins right now. Families and tutors agree on fees, trial classes, and schedules directly.",
  },
  {
    q: "How does consent work for students under 18?",
    a: "If a student declares an age under 18, a separate parent or guardian email address or mobile number must verify consent via one-time code before the requirement can be submitted.",
  },
  {
    q: "What happens if a tutor does not respond in time?",
    a: "Each matched tutor receives an exclusive response window (configured on the platform, typically 30 minutes) to accept or decline. If they do not respond in time, the request automatically rotates to the next eligible tutor in your locality.",
  },
];

export function HomeClient() {
  const router = useRouter();
  const [areas, setAreas] = useState<AreaPublic[]>([]);
  const [categories, setCategories] = useState<SubjectHierarchyFull[]>([]);
  const [tutors, setTutors] = useState<TutorCard[]>([]);
  const [tutorsLoaded, setTutorsLoaded] = useState(false);
  const [tutorsError, setTutorsError] = useState<string | null>(null);
  const [forbiddenDismissed, setForbiddenDismissed] = useState(false);

  // Hero inline search state
  const [subjectQuery, setSubjectQuery] = useState("");
  const [selectedSubjectId, setSelectedSubjectId] = useState("");
  const [selectedLevelId, setSelectedLevelId] = useState("");
  const [selectedCityId, setSelectedCityId] = useState("");
  const [selectedAreaId, setSelectedAreaId] = useState("");

  // Lower interactive states
  const [journeyTab, setJourneyTab] = useState<"STUDENT" | "TUTOR">("STUDENT");
  const [openFaq, setOpenFaq] = useState<number>(0);

  const loadFeaturedTutors = useCallback(() => {
    setTutorsLoaded(false);
    setTutorsError(null);
    searchTutors({})
      .then(({ data }) => {
        // Never fabricate tutor listings on homepage — display only real returned records
        setTutors(data.tutors.slice(0, 3));
      })
      .catch(() => {
        setTutors([]);
        setTutorsError("Could not load approved tutors right now. Please try again shortly.");
      })
      .finally(() => {
        setTutorsLoaded(true);
      });
  }, []);

  useEffect(() => {
    let active = true;
    fetchSearchData()
      .then(({ data }) => {
        if (!active) return;
        setAreas(data.areas);
        setCategories(data.categories);
      })
      .catch(() => {});

    loadFeaturedTutors();

    return () => {
      active = false;
    };
  }, [loadFeaturedTutors]);

  const levelOptions = useMemo<AutocompleteOption[]>(() => {
    const out: AutocompleteOption[] = [];
    for (const cat of categories) {
      for (const board of cat.boards) {
        for (const lvl of board.levels) {
          out.push({
            value: lvl.id,
            label: `${lvl.name} · ${board.name}`,
            subtitle: cat.name,
          });
        }
      }
    }
    return out;
  }, [categories]);

  const subjectOptions = useMemo<AutocompleteOption[]>(() => {
    const byName = new Map<string, AutocompleteOption>();
    for (const cat of categories) {
      for (const board of cat.boards) {
        for (const lvl of board.levels) {
          if (selectedLevelId && lvl.id !== selectedLevelId) continue;
          for (const subj of lvl.subjects) {
            const key = selectedLevelId ? subj.id : subj.name.toLowerCase();
            if (!byName.has(key)) {
              byName.set(key, {
                value: subj.id,
                label: subj.name,
                subtitle: selectedLevelId ? `${lvl.name} · ${board.name}` : cat.name,
              });
            }
          }
        }
      }
    }
    return Array.from(byName.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [categories, selectedLevelId]);

  const cityOptions = useMemo<AutocompleteOption[]>(() => {
    const map = new Map<string, { name: string; count: number }>();
    for (const a of areas) {
      const cityName = a.city_name || "City";
      const prev = map.get(a.city_id);
      if (prev) prev.count += 1;
      else map.set(a.city_id, { name: cityName, count: 1 });
    }
    return Array.from(map.entries())
      .map(([id, info]) => ({
        value: id,
        label: info.name,
        subtitle: `${info.count} ${info.count === 1 ? "area" : "areas"}`,
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [areas]);

  const areaOptions = useMemo<AutocompleteOption[]>(() => {
    if (!selectedCityId) return [];
    return areas
      .filter((a) => a.city_id === selectedCityId)
      .map((a) => ({
        value: a.id,
        label: a.name,
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [areas, selectedCityId]);

  const selectedCityLabel = useMemo(
    () => cityOptions.find((c) => c.value === selectedCityId)?.label ?? "",
    [cityOptions, selectedCityId]
  );

  const handleHeroSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const qs = new URLSearchParams();
    if (selectedSubjectId && selectedLevelId) qs.set("subject_id", selectedSubjectId);
    else if (subjectQuery.trim()) qs.set("q", subjectQuery.trim());
    if (selectedLevelId) qs.set("level_id", selectedLevelId);
    if (selectedCityId) qs.set("city_id", selectedCityId);
    if (selectedAreaId) qs.set("area_id", selectedAreaId);
    const target = qs.toString();
    router.push(target ? `/search?${target}` : "/search");
  };

  const activeSteps = journeyTab === "STUDENT" ? STUDENT_STEPS : TUTOR_STEPS;

  return (
    <div className="space-y-16 sm:space-y-20">
      <Suspense fallback={null}>
        <ForbiddenBanner
          dismissed={forbiddenDismissed}
          onDismiss={() => setForbiddenDismissed(true)}
        />
      </Suspense>
      {/* 1. Dual-Purpose Hero */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 sm:pt-14">
        <div className="max-w-3xl space-y-4">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--brand-light)] text-[var(--brand)] text-xs font-semibold border border-[var(--brand)]/20">
            <MapPin className="w-3.5 h-3.5" />
            Local Tutor Discovery · Nagpur &amp; Amravati
          </div>
          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-[var(--dark)] leading-[1.1]">
            Find the Right Tutor.
            <br />
            Or Become One.
          </h1>
          <p className="text-base text-[var(--mid)] max-w-2xl leading-relaxed">
            Browse platform-reviewed local tutors by subject, class, and locality with no login required. Your contact details stay hidden until a tutor accepts your requirement.
          </p>
        </div>

        {/* Equal-importance dual cards */}
        <div className="mt-8 grid lg:grid-cols-12 gap-5 items-stretch">
          {/* Student Card with Inline Search */}
          <form
            onSubmit={handleHeroSearch}
            className="lg:col-span-7 gk-card p-6 sm:p-7 flex flex-col justify-between bg-[var(--white)] border-[var(--brand)]/20"
          >
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <span className="text-xs font-bold uppercase tracking-wide text-[var(--brand)]">
                  For Students &amp; Parents
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--green-light)] text-[var(--green)]">
                  <Lock className="w-3 h-3" /> Contact Hidden Until Accept
                </span>
              </div>
              <h2 className="text-2xl font-bold text-[var(--dark)]">
                I&apos;m looking for a tutor
              </h2>
              <p className="text-sm text-[var(--mid)] mt-1">
                Search home and online tutors across CBSE, ICSE, and Maharashtra State Board.
              </p>

              <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-end">
                <div className="min-w-0">
                  <label htmlFor="hero-subject" className="block text-xs font-semibold text-[var(--dark3)] mb-1.5">
                    Subject
                  </label>
                  <AutocompleteSelect
                    id="hero-subject"
                    ariaLabel="Subject"
                    allowCustom
                    value={subjectQuery}
                    options={subjectOptions}
                    placeholder="Maths, Science, Physics..."
                    emptyText="No matching subjects"
                    onChange={(val, opt) => {
                      if (opt) {
                        setSubjectQuery(opt.label);
                        setSelectedSubjectId(selectedLevelId ? opt.value : "");
                      } else {
                        setSubjectQuery(val);
                        setSelectedSubjectId("");
                      }
                    }}
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="hero-level" className="block text-xs font-semibold text-[var(--dark3)] mb-1.5">
                    Class &amp; Board
                  </label>
                  <AutocompleteSelect
                    id="hero-level"
                    ariaLabel="Class & Board"
                    value={selectedLevelId}
                    options={levelOptions}
                    placeholder="All Classes & Boards"
                    emptyText="No matching classes"
                    onChange={(val) => {
                      setSelectedLevelId(val);
                      setSelectedSubjectId("");
                    }}
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="hero-city" className="block text-xs font-semibold text-[var(--dark3)] mb-1.5">
                    City
                  </label>
                  <AutocompleteSelect
                    id="hero-city"
                    ariaLabel="City"
                    value={selectedCityId}
                    options={cityOptions}
                    placeholder="All Cities"
                    emptyText="No active cities"
                    onChange={(val) => {
                      setSelectedCityId(val);
                      setSelectedAreaId("");
                    }}
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="hero-area" className="block text-xs font-semibold text-[var(--dark3)] mb-1.5">
                    Area / Locality
                  </label>
                  <AutocompleteSelect
                    id="hero-area"
                    ariaLabel="Area or Locality"
                    disabled={!selectedCityId}
                    value={selectedAreaId}
                    options={areaOptions}
                    placeholder={
                      selectedCityId
                        ? `All Areas in ${selectedCityLabel}`
                        : "Select a city first"
                    }
                    emptyText="No areas found in this city"
                    onChange={(val) => setSelectedAreaId(val)}
                  />
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[var(--border)]">
              <span className="text-xs text-[var(--mid)]">
                No account needed to browse or shortlist up to 3 tutors.
              </span>
              <button type="submit" className="gk-btn-primary px-6 py-2.5">
                <Search className="w-4 h-4" />
                Find Tutors
              </button>
            </div>
          </form>

          {/* Tutor Card */}
          <div className="lg:col-span-5 gk-card p-6 sm:p-7 flex flex-col justify-between bg-[var(--white)]">
            <div>
              <span className="text-xs font-bold uppercase tracking-wide text-[var(--dark3)]">
                For Educators &amp; Subject Experts
              </span>
              <h2 className="text-2xl font-bold text-[var(--dark)] mt-3">
                I&apos;m a tutor
              </h2>
              <p className="text-sm text-[var(--mid)] mt-1">
                Showcase your qualifications and connect with students in your preferred Nagpur or Amravati localities.
              </p>

              <ul className="mt-5 space-y-2.5 text-sm text-[var(--dark3)]">
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[var(--brand)] shrink-0 mt-0.5" />
                  <span>Choose your subjects, boards, and home/online mode</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[var(--brand)] shrink-0 mt-0.5" />
                  <span>Earn a platform-reviewed profile badge after onboarding</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[var(--brand)] shrink-0 mt-0.5" />
                  <span>No pay-to-play coins — accept enquiries that fit your schedule</span>
                </li>
              </ul>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[var(--border)]">
              <Link href="/auth?purpose=REGISTRATION&next=/tutor/wizard" className="gk-btn-outline px-5 py-2.5">
                Join as Tutor <ArrowRight className="w-4 h-4" />
              </Link>
              <Link href="/#how-it-works" className="text-xs font-semibold text-[var(--mid)] hover:text-[var(--brand)]">
                How review works
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Find Tutors by Subject */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold text-[var(--dark)]">
              Find Tutors by Subject
            </h2>
            <p className="text-sm text-[var(--mid)] mt-1">
              Explore school boards and core academic subjects across Nagpur and Amravati.
            </p>
          </div>
          <Link href="/search" className="text-sm font-semibold text-[var(--brand)] hover:underline inline-flex items-center gap-1">
            Browse all subjects <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {CORE_SUBJECTS.map((subj) => {
            const Icon = subj.icon;
            return (
              <Link
                key={subj.name}
                href={`/search?q=${encodeURIComponent(subj.name)}`}
                className="gk-card gk-card-interactive p-5 group flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="text-base font-bold text-[var(--dark)] group-hover:text-[var(--brand)] transition-colors">
                      {subj.name}
                    </h3>
                    <span className="w-9 h-9 rounded-xl bg-[var(--brand-pale)] text-[var(--brand)] flex items-center justify-center shrink-0">
                      <Icon className="w-4.5 h-4.5" />
                    </span>
                  </div>
                  <p className="text-sm text-[var(--mid)] mt-2 leading-relaxed">{subj.desc}</p>
                </div>
                <span className="text-xs font-semibold text-[var(--brand)] inline-flex items-center gap-1 group-hover:gap-1.5 transition-all">
                  Find tutors <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      {/* 3. Discover Approved Local Tutors (REAL DB RECORDS ONLY — zero fake people) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold text-[var(--dark)]">
              Discover Approved Local Tutors
            </h2>
            <p className="text-sm text-[var(--mid)] mt-1">
              Every listed tutor completes qualification and onboarding review before appearing in search. Contact numbers remain private until a tutor accepts your request.
            </p>
          </div>
          <Link href="/search" className="text-sm font-semibold text-[var(--brand)] hover:underline inline-flex items-center gap-1">
            View all tutors <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        {!tutorsLoaded ? (
          <div className="grid md:grid-cols-3 gap-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="gk-card p-5 h-44 animate-pulse bg-[var(--surface2)]" />
            ))}
          </div>
        ) : tutorsError ? (
          <div role="alert" className="gk-card p-8 text-center space-y-3 bg-[var(--white)]">
            <h3 className="text-base font-bold text-[var(--dark)]">
              Unable to load tutor listings
            </h3>
            <p className="text-sm text-[var(--mid)] max-w-md mx-auto">
              {tutorsError}
            </p>
            <button type="button" onClick={loadFeaturedTutors} className="gk-btn-outline">
              Retry
            </button>
          </div>
        ) : tutors.length === 0 ? (
          <div className="gk-card p-8 text-center space-y-3 bg-[var(--white)]">
            <div className="w-11 h-11 mx-auto rounded-full bg-[var(--brand-light)] text-[var(--brand)] flex items-center justify-center">
              <UserCheck className="w-5 h-5" />
            </div>
            <h3 className="text-lg font-bold text-[var(--dark)]">
              Onboarding Founding Tutors in Nagpur &amp; Amravati
            </h3>
            <p className="text-sm text-[var(--mid)] max-w-xl mx-auto leading-relaxed">
              We only display real, approved tutors here — never sample or placeholder profiles. Are you a teacher in Nagpur or Amravati? List your profile to be among the first reviewed tutors students discover.
            </p>
            <div className="pt-1 flex flex-wrap justify-center gap-3">
              <Link href="/auth?purpose=REGISTRATION&next=/tutor/wizard" className="gk-btn-primary">
                Register as a Tutor <ArrowRight className="w-4 h-4" />
              </Link>
              <Link href="/search" className="gk-btn-outline">
                Open Search Page
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {tutors.map((t) => (
              <div key={t.id} className="gk-card gk-card-interactive p-5 flex flex-col justify-between gap-4 bg-[var(--white)]">
                <div className="space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="w-12 h-12 rounded-full bg-[var(--brand-light)] text-[var(--brand)] font-bold text-sm flex items-center justify-center shrink-0">
                      {t.full_name
                        .split(/\s+/)
                        .filter(Boolean)
                        .map((w) => w[0])
                        .slice(0, 2)
                        .join("")
                        .toUpperCase() || "T"}
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-base font-bold text-[var(--dark)] truncate">
                        {t.full_name}
                      </h3>
                      <p className="text-xs text-[var(--mid)]">
                        {t.stream} · {t.years_experience} yrs exp
                      </p>
                      <span className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--green-light)] text-[var(--green)]">
                        <CheckCircle2 className="w-3 h-3" /> Verified Tutor
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {Array.from(new Set(t.subjects.map((s) => s.subject_name)))
                      .slice(0, 3)
                      .map((subjName) => (
                        <span
                          key={subjName}
                          className="px-2 py-0.5 rounded-md bg-[var(--surface2)] text-[var(--dark3)] text-[11px] font-medium"
                        >
                          {subjName}
                        </span>
                      ))}
                  </div>

                  <p className="text-xs text-[var(--mid)] flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{t.service_areas.join(", ") || "Local area"}</span>
                  </p>
                </div>

                <div className="pt-3 border-t border-[var(--border)] flex items-center justify-between text-xs">
                  <span className="text-[var(--mid)]">
                    {t.teaching_mode === "BOTH"
                      ? "Home & Online"
                      : t.teaching_mode === "OFFLINE"
                      ? "Home Tuition"
                      : "Online"}
                  </span>
                  <Link
                    href={`/tutors/${encodeURIComponent(t.id)}`}
                    className="font-semibold text-[var(--brand)] hover:underline inline-flex items-center gap-1"
                  >
                    View Profile <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 4. Grow Your Teaching Opportunities */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="gk-card p-6 sm:p-10 bg-gradient-to-br from-[var(--brand-pale)] via-[var(--white)] to-[var(--surface)] grid lg:grid-cols-2 gap-8 items-center">
          <div className="rounded-2xl bg-[var(--white)] border border-[var(--border)] p-6 sm:p-8 space-y-5">
            <div className="text-xs font-bold uppercase tracking-wider text-[var(--brand)]">
              Built for Local Educators
            </div>
            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-1">
                <div className="font-bold text-[var(--dark)]">Area-Level Matching</div>
                <p className="text-[var(--mid)]">Select up to 5 localities within Nagpur or Amravati.</p>
              </div>
              <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-1">
                <div className="font-bold text-[var(--dark)]">Flexible Schedule</div>
                <p className="text-[var(--mid)]">Toggle busy hours or specific days anytime from your dashboard.</p>
              </div>
              <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-1">
                <div className="font-bold text-[var(--dark)]">Platform Review</div>
                <p className="text-[var(--mid)]">Every approved tutor displays a clear platform-reviewed badge.</p>
              </div>
              <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-1">
                <div className="font-bold text-[var(--dark)]">Zero Commission Coins</div>
                <p className="text-[var(--mid)]">Settle tuition fees directly with students and parents.</p>
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <div className="text-xs font-bold text-[var(--brand)]">
              Grow Your Teaching Opportunities
            </div>
            <h2 className="text-3xl font-extrabold text-[var(--dark)] leading-tight">
              Are you a teacher in Nagpur or Amravati?
            </h2>
            <p className="text-sm text-[var(--mid)] leading-relaxed">
              Create your teaching profile and let local students and parents discover your expertise without cold calls or commission-heavy middlemen.
            </p>
            <div className="grid sm:grid-cols-2 gap-3 pt-1">
              <div className="rounded-xl bg-[var(--white)] border border-[var(--border)] p-4">
                <div className="text-sm font-bold text-[var(--dark)]">Platform Review</div>
                <p className="text-xs text-[var(--mid)] mt-1">
                  Submit degree or subject proof once. Approved tutors appear in public search.
                </p>
              </div>
              <div className="rounded-xl bg-[var(--white)] border border-[var(--border)] p-4">
                <div className="text-sm font-bold text-[var(--dark)]">Qualified Local Leads</div>
                <p className="text-xs text-[var(--mid)] mt-1">
                  Receive verified student requests matching your localities with a dedicated response window.
                </p>
              </div>
            </div>
            <div className="pt-2 flex flex-wrap items-center gap-4">
              <Link href="/auth?purpose=REGISTRATION&next=/tutor/wizard" className="gk-btn-primary px-5 py-2.5">
                Register as a Tutor <ArrowRight className="w-4 h-4" />
              </Link>
              <span className="text-xs text-[var(--mid)]">
                Direct fee settlement with students &amp; parents
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 5. How GuruKhojo Works (Separate Student & Tutor Journeys) */}
      <section id="how-it-works" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6 scroll-mt-20">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold text-[var(--dark)]">
              How GuruKhojo Works
            </h2>
            <p className="text-sm text-[var(--mid)] mt-1">
              Clear, separate journeys for students and tutors — built around privacy and consent.
            </p>
          </div>

          <div className="inline-flex p-1 rounded-xl bg-[var(--white)] border border-[var(--border)]">
            <button
              type="button"
              onClick={() => setJourneyTab("STUDENT")}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                journeyTab === "STUDENT"
                  ? "bg-[var(--brand-solid)] text-white"
                  : "text-[var(--dark3)] hover:text-[var(--brand)]"
              }`}
            >
              For Students &amp; Parents
            </button>
            <button
              type="button"
              onClick={() => setJourneyTab("TUTOR")}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                journeyTab === "TUTOR"
                  ? "bg-[var(--brand-solid)] text-white"
                  : "text-[var(--dark3)] hover:text-[var(--brand)]"
              }`}
            >
              For Tutors
            </button>
          </div>
        </div>

        <div className="grid md:grid-cols-3 gap-4">
          {activeSteps.map((s, idx) => {
            const Icon = s.icon;
            return (
              <div key={s.step} className="gk-card p-6 space-y-3 bg-[var(--white)]">
                <div className="flex items-center justify-between">
                  <div className="w-11 h-11 rounded-xl bg-[var(--brand-pale)] text-[var(--brand)] flex items-center justify-center">
                    <Icon className="w-5 h-5" />
                  </div>
                  <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--mid)] tabular-nums">
                    Step {idx + 1} of 3
                  </span>
                </div>
                <h3 className="text-base font-bold text-[var(--dark)]">{s.step}</h3>
                <p className="text-sm text-[var(--mid)] leading-relaxed">{s.body}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* 6. Frequently Asked Questions */}
      <section id="faq" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 scroll-mt-20">
        <div className="grid lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-4 space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold text-[var(--dark)]">
              Frequently Asked Questions
            </h2>
            <p className="text-sm text-[var(--mid)] leading-relaxed">
              Straight answers on privacy, tutor verification, one-time code sign-in, and tuition fees.
            </p>
          </div>

          <div className="lg:col-span-8 space-y-3">
            {FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q} className="gk-card overflow-hidden bg-[var(--white)]">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                    className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 font-semibold text-sm text-[var(--dark)] cursor-pointer hover:bg-[var(--surface)]"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-[var(--mid)] shrink-0 transition-transform ${
                        isOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-4 text-sm text-[var(--dark3)] leading-relaxed border-t border-[var(--border)] pt-3">
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}

function ForbiddenBanner({
  dismissed,
  onDismiss,
}: {
  dismissed: boolean;
  onDismiss: () => void;
}) {
  const searchParams = useSearchParams();
  if (dismissed || searchParams.get("error") !== "forbidden") return null;
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
      <div
        role="alert"
        className="rounded-xl bg-[var(--amber-light)] border border-[var(--amber)]/30 px-4 py-3 text-xs text-[var(--dark3)] flex items-center justify-between gap-3"
      >
        <span>
          <strong>Access restricted:</strong> Your current account does not have permission to open that workspace page.
        </span>
        <button
          type="button"
          onClick={onDismiss}
          className="font-semibold text-[var(--brand)] hover:underline shrink-0 cursor-pointer"
        >
          Dismiss
        </button>
      </div>
    </div>
  );
}
