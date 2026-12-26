# Architecture & System Design Audit

Aligned with principles from [`donnemartin/system-design-primer`](https://github.com/donnemartin/system-design-primer) — deliberately optimized for **simplicity, low cost, and reliability on Hostinger Premium Web Hosting** (zero microservices, Kafka, Redis, or Docker required at launch).

---

## 1. Current vs Improved Architecture

### Before Audit
```mermaid
flowchart LR
  User["Browser"] --> Next["Next.js App Router"]
  Next --> API["API Route Handlers"]
  API --> DB["MySQL 8.0 / MariaDB"]
  API --> MSG["MSG91 (no timeout)"]
```
Weaknesses found: every public search hit MySQL directly (no cache-aside / CDN `Cache-Control`), no in-memory IP backpressure limiter before DB queries, no outbound SMS timeout, and missing composite indexes on hot duplicate-guard & cron queries.

### After Audit (Implemented)
```mermaid
flowchart LR
  User["Browser"] --> CDN["Hostinger CDN / Browser Cache (s-maxage + SWR)"]
  CDN --> Next["Next.js 16 App Router (Node 22)"]
  Next --> RL["Bounded In-Memory Rate Limiter (5,000 keys)"]
  RL --> Cache["Bounded LRU TTL Cache-Aside (200 entries)"]
  Cache -->|"MISS + Invalidated on write"| Pool["mysql2 Pool (limit=5, UTC timezone: 'Z')"]
  Pool --> DB["MySQL 8.0 / MariaDB (42 tables, 2 views, 8 triggers + composite indexes)"]
  Cron["Hostinger Cron Job"] -->|"POST /api/v1/cron/run (CRON_SECRET)"| Jobs["13 Idempotent Jobs"]
  Jobs --> Pool
  Next -->|"Optional (5s timeout)"| MSG["MSG91 SMS / Hostinger SMTP Email"]
```

---

## 2. CAP Theorem & Consistency Choices
| Domain | Consistency Model | Reason |
|---|---|---|
| Lead claiming (`acceptLeadAtomic`) | **Strong (CP)** | Conditional `UPDATE ... WHERE status='ASSIGNED'` + `uq_lead_single_assigned` guarantees at most one tutor wins |
| Auth sessions & OTP verification | **Strong (CP)** | Revocation, attempt limits (`<= 3`), and single-use hard deletes always read MySQL directly |
| Public search catalog & tutor listings | **Eventual (AP, bounded TTL)** | 5-min (`search:data`) & 60-sec (`search:tutors`) Cache-Aside + active prefix invalidation on writes |

---

## 3. Back-of-the-Envelope Capacity Estimates (Planning Assumptions — Not Benchmarks)
Assume early city launch (**Nagpur + Amravati**):
- **Active users/day:** ~500 students + ~250 tutors
- **Page/API reads:** ~15,000 req/day → avg **~0.17 RPS**, peak **~3–10 RPS**
- **Lead writes:** ~100 leads/day → **< 0.01 RPS** (write-light, **~150:1 read:write ratio**, ideal for Cache-Aside!)
- **Storage growth:** ~100 leads × ~2 KB = ~200 KB/day (~73 MB/year excluding binary documents)
- **Hostinger Premium fit:** Easily served by a single Node.js instance + `MYSQL_POOL_LIMIT=5` with CDN `s-maxage` absorbing burst reads.

---

## 4. Database Architecture & Indexing
- **Relational schema:** Migrations `001` and `003`–`014` (`42` tables, `2` views, `8` triggers), InnoDB, `utf8mb4`, UTC connection pool (`timezone: "Z"`) with IST (`+05:30`) SQL offsets where calendar-day limits apply.
- **No sharding / NoSQL needed yet:** Single-node MySQL comfortably handles tens of millions of indexed rows at current read/write ratios.
- **Migration 004 (`004_performance_indexes.sql`)** and subsequent migrations add targeted composite indexes covering duplicate-lead checks, busy-slot timing overlaps, cron scans (`expire_stale_leads`, `metric_recalculation`, `busy_expiry`, `inactivity_checker`), and hourly rate limits.

---

## 5. Key System Invariants
1. **Only one `ASSIGNED` row per lead** (`uq_lead_single_assigned`).
2. **Search ranking ≠ lead distribution** (score DESC vs Top-5 Round-Robin).
3. **Zero coordinates (`lat`/`lng`) in public payloads.**
4. **Student contact hidden until `ACCEPTED`.**
5. **Append-only `consent_logs` & immutable `audit_logs` via triggers.**
6. **Deploy-time migrations only** (`scripts/migrate.mjs` with `GET_LOCK` + SHA-256 checksums).

---

## 6. Future Scalability Roadmap (Only When Measured Traffic Warrants)
1. **Stage 1 (0–10K DAU — Current):** Single Hostinger Node.js + MySQL + CDN `s-maxage` + bounded in-memory cache.
2. **Stage 2 (10K–100K DAU):** Move to VPS + managed MySQL + shared **Redis** (replacing per-instance cache & rate limiter) + dedicated worker process.
3. **Stage 3 (100K+ DAU):** Read replicas for public search, Meilisearch/OpenSearch for typo-tolerant faceted search, and separate stateless API nodes behind a load balancer.
