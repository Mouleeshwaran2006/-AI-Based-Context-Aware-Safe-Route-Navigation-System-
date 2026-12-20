# Building an incident dataset from local news (2025-2026)

This is a legitimate, well-known way to build a crime dataset when police data is not public. It is also
easy to do badly. Read sections 1 and 2 first: they decide whether the result is something you can defend.

## 1. What you get, and what you do not
You get **media-reported incidents**: crimes that were reported to police *and* covered by the press,
each one read and confirmed by a team member, placed on the map at the precision the article allows.
You do **not** get "how dangerous each street is". News under-reports crime (most incidents never appear),
favours serious or unusual cases, covers some areas more than others, and often gives only "near X".
The app labels this data "Media reports" and says so next to every score. Describe it the same way in your report.
Realistic size: **hundreds** of incidents over two years for one city, not thousands. That is enough for the
rule-based scoring and hotspot maps; it is **too small to train or evaluate XGBoost honestly**, so do not
run `train_risk_model` on it.

## 2. Is it allowed? (not legal advice: check your institution's rules)
- **Use the feeds the publishers provide** (RSS/Atom). Do not scrape article pages or bypass paywalls. The tool
  reads feeds only, checks each site's `robots.txt` first, sends an identifying User-Agent and waits between requests.
- **Store facts, not articles.** The sheet keeps headline, link, outlet and date. You record *what/where/when* in your
  own words. Do not copy article text, photos or quotes into the dataset or the app. Cite the outlets in your report.
- **Never record names** of victims, accused, relatives, schools or exact home addresses, not even in notes.
- **Sensitive reports** (sexual violence, molestation): the tool places these at **area level only**, drops road names and
  ignores any coordinates you type. Do not try to work around this.
- Do not use the data to name or shame an area or person. Wording in the app stays "estimated risk".
- If your college has an ethics or data-protection process, tell them you are processing news about crimes and
  that personal data is excluded by design.

## 3. Where the data comes from
| Source | How | Notes |
|---|---|---|
| The Hindu (Chennai, Coimbatore, Madurai, Tiruchirappalli), Times of India (Chennai), DT Next (Chennai, Tamil Nadu) | official RSS feeds already listed in `data/news/feeds.json` (checked Dec 2026) | feeds show only the **latest items**, so run the collector regularly |
| TV channels / Tamil dailies | many channels publish a YouTube feed: `https://www.youtube.com/feeds/videos.xml?channel_id=<ID>` (find the ID on the channel's About tab). For dailies (Dinamalar, Dinamani, Daily Thanthi, Dinakaran) look for an RSS link on the site. | add entries to `feeds.json`; if a site has no feed, **do not scrape it**: read it by hand instead |
| Blogs | any blog with an RSS/Atom feed | quality varies: the human review decides |
| Earlier months of 2025 | (a) hand search on the outlets' own websites, adding rows to the sheet; (b) the optional month-by-month Google News search backfill (`google_news` entries, disabled by default) | (b) returns headlines and links only, may be blocked by robots.txt (the tool then skips it), and you must read Google's terms before enabling it |

Start collecting **now** and run it every week: that is the cheapest way to get complete 2026 coverage.

## 4. Step by step
```bash
cd ai-service
# 1. Collect candidates (safe to repeat: it only ADDS rows and never touches your review columns)
python -m training.news_collect --from 2025-01-01 --to 2026-12-31
#    -> data/news/candidates.csv

# 2. Review (section 5). Easiest for a team: upload candidates.csv to Google Sheets, review together,
#    download as CSV and replace the file. Keep the header row unchanged.

# 3. Build the dataset
python -m training.news_build --city chennai --from 2025-01-01 --to 2026-12-31
#    -> data/processed/incidents.csv  +  incidents.csv.meta.json (dataset card)  +  data/news/rejected.csv

# 4. Restart the AI service and open http://localhost:8000/model-info : it should say "Media reported ..."
```
Sharing with teammates: `data/news/candidates.csv` (your review sheet) is normal to commit. The built dataset in `data/processed/`
is git-ignored by default; to share it on purpose use `git add -f data/processed/incidents.csv data/processed/incidents.csv.meta.json`
(it holds only area-level facts, no personal data). Never commit third-party downloaded datasets to this public repository.

Set `GEOCODER_USER_AGENT` (and optionally `NEWS_USER_AGENT`) to something that identifies you, for example
`"SafeRoute-College-Project/1.0 (you@college.edu)"`. The build refuses to overwrite an `incidents.csv` it did not create unless you pass `--force`.

## 5. Review rules (the heart of the dataset quality)
Open each link, read the article, then fill these columns. Leave `include` blank until you have decided.

| Column | What to enter |
|---|---|
| `include` | `yes` only if ALL are true: it happened in a **public place or on transport** (road, bus, station, market, park, ATM, auto/cab ride); it is a **personal-safety** incident (list below); the **place** is known at least to an area; the **date** is known. Otherwise `no`. |
| `category` | `assault`, `harassment`, `chain_snatching`, `theft`, `crowded_theft`, `isolated_stretch`, `poor_lighting`, `unsafe_area`, `other` |
| `severity` | 1 petty/no injury, 2 theft without violence, 3 snatching, robbery or harassment, 4 physical attack/weapon, 5 grievous harm, kidnapping, sexual violence |
| `incident_date` | when it **happened** (`2025-03-14`). If the article does not say, leave blank: the publication date is used and counted in the dataset card |
| `time_of_day` | `21`, `9 pm`, or `night`, `evening`, `morning`, `afternoon`, `late_night`. Blank if unknown |
| `area` | a locality from `gazetteer_chennai.csv` (add new ones to that file) |
| `road_or_landmark` | e.g. `Koyambedu bus stand` if the article names one. Blank if not |
| `lat`, `lon` | only if you looked the exact spot up on openstreetmap.org. Normally leave blank |
| `sensitive` | `yes` for sexual violence/molestation (default is taken from the suggestion). Never `no` for those |
| `notes` | your own reasoning, **no personal details** |

**Include**: chain snatching, mobile/bag snatching, street robbery, molestation or stalking in public, assault on a
traveller, kidnapping attempts, drunk or abusive behaviour towards women on transport, attacks near stations/bus stops.
**Exclude**: domestic violence at home, cyber crime and fraud, murders with a personal motive and no public-safety
angle, accidents (unless a road hazard repeatedly harms pedestrians), political/communal news, court reports about
old cases (use the date of the *incident*), anything without a place you can defend.
**When unsure, choose `no`.** A smaller, clean dataset is better than a larger, doubtful one.
Rows the build refuses (wrong date, unknown place, bad category) are listed with the reason in `data/news/rejected.csv`: fix and rebuild.

## 6. Prove the reviewing is reliable (strong for your report)
Pick the same 50 candidates; two people review them **independently** in separate copies; then run
```bash
python -m training.news_agreement --a reviewer_a.csv --b reviewer_b.csv
```
It prints percentage agreement and Cohen's kappa for `include` and `category`, and lists every disagreement. Discuss those,
write down the rules you agree (add them to your own decisions log), and report the numbers. Aim for kappa of at least 0.6.

## 7. How this data changes the scores
- **Trust**: one outlet 0.6, two outlets 0.8, three or more 0.9 (news is unverified; independent confirmation helps).
- **Precision**: area-level places spread over about 1.2 km and count less per point than an exact one; road-level about 400 m;
  typed coordinates 150 m. A route near a vague incident gets "location is approximate" in its warnings.
- **Merging**: the same category in the same place within 2 days becomes one incident with a report count.
- Community reports and verified in-app reports still add to this, as before.

## 8. Time and effort
About 2-3 minutes per candidate. 300 candidates is roughly 10-15 person-hours, so share it across the team and
review in short sessions.

## 9. What you can claim
"Media-reported incidents from [outlets], [date range], collected from publisher RSS feeds, each confirmed by a human
reviewer (inter-reviewer kappa = ...), geocoded with OpenStreetMap; locations approximate; sexual-violence reports
area-level only." Do not claim it is representative of actual crime, and do not present it as police data.
