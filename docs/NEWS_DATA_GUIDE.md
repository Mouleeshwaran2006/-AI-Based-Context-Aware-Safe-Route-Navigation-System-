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

## 1b. Scope: Chennai, Kancheepuram and Chengalpattu districts
Everything is limited to these three districts (`data/news/regions.json`). To make "all areas" something you can
measure instead of assume:
1. **Build the complete place list once** (needs internet): `python -m training.build_gazetteer`. It downloads every city,
   town, suburb, neighbourhood and village inside each district's boundary from OpenStreetMap, with Tamil names and
   coordinates, into `data/news/gazetteer_chennai_region.csv`. The tools then use it automatically. (Until you run it,
   the small starter list is used; it was written from memory, so treat its districts as unchecked.)
2. Reviewers pick `area` from that list. An area outside the three districts is refused with the reason (for example Avadi
   and Poonamallee are in Tiruvallur district). Place coordinates come from the list, with a precision that depends on the
   kind of place (neighbourhood 600 m, suburb 1 km, town 2.5 km, city 4 km).
3. Statewide feeds (`scope: state`) only keep stories that name a place or district of the project; city editions keep everything.
4. After building, run `python -m training.news_coverage`: per district it shows how many places have at least one incident and
   which large places have none (`data/news/coverage.csv`). **Expect uneven coverage**: busy parts of Chennai will have many
   reports, rural parts of Chengalpattu and Kancheepuram few. A place with no data is shown in the app as "limited data",
   never as "safe". Use the gap list to decide where to look next (local Tamil papers, police press notes, the community form).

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
| The Hindu (Chennai, Tamil Nadu, Coimbatore, Madurai, Tiruchirappalli), DT Next (Chennai, Tamil Nadu); Times of India (Chennai, Coimbatore) is listed but **disabled by default** because its RSS terms allow personal use only | official RSS feeds in `data/news/feeds.json`, addresses cross-checked against Feeder's lists (checked Oct 2026). **I did not read The Hindu's or DT Next's terms: you must, before enabling a feed.** | feeds show only the **latest items**, so run the collector regularly |
| TV channels / Tamil dailies | many channels publish a YouTube feed: `https://www.youtube.com/feeds/videos.xml?channel_id=<ID>` (find the ID on the channel's About tab). For dailies (Dinamalar, Dinamani, Daily Thanthi, Dinakaran) look for an RSS link on the site. | add entries to `feeds.json`; if a site has no feed, **do not scrape it**: read it by hand instead |
| Blogs | any blog with an RSS/Atom feed | quality varies: the human review decides |
| Earlier months of 2025 | (a) hand search on the outlets' own websites, adding rows to the sheet; (b) the optional month-by-month Google News search backfill (`google_news` entries, disabled by default) | (b) returns headlines and links only, may be blocked by robots.txt (the tool then skips it), and you must read Google's terms before enabling it |

### Social media and "many websites"
- **Websites without RSS:** many publish a *news sitemap* (title, date, link of recent articles). The tool reads those too
  (`"type": "news_sitemap"`). If a site offers neither RSS nor a sitemap, **do not scrape it**; read it by hand and add rows.
- **Blogs:** worth adding only if they have a feed. A scan of the public "Chennai blogs" feed lists (Dec 2026) found food,
  business, marketing and property blogs, and no local crime or safety blogs, so do not expect much here.
- **Social media (X/Twitter, Facebook, Instagram, WhatsApp, Telegram, Reddit): not collected, on purpose.** Their terms forbid
  automated collection (the tool's robots.txt check refuses them), most groups are private, and posts mix personal data,
  rumours and accusations about named people. Collecting them could also breach data-protection law (India's DPDP Act 2023) and
  get your accounts banned. It also gives poor data: unverified, duplicated, often old.
- **What IS allowed and works better:** (1) read the official accounts and press pages of Greater Chennai Police, Tambaram,
  Avadi, Chengalpattu and Kancheepuram police by hand and add rows; (2) news channels' YouTube feeds (titles only) for TV
  coverage; (3) **a community form** (below): people who want to report an incident tell you directly, with consent. Share the
  form link in college and community groups. That is how social media becomes a *legitimate* source.

### Community report form (Google Form)
Questions (keep the wording: the importer finds answers by these titles) and settings:
| Question | Type |
|---|---|
| What happened? | multiple choice: Chain/phone/bag snatching; Harassment / stalking / molestation; Physical attack or robbery; Theft or pickpocketing; Poor lighting / isolated road; Other |
| When did it happen (date) | date |
| Time of day | dropdown: morning, afternoon, evening, night, late_night |
| Area / locality | short answer (give the link to your place list) |
| Road or landmark | short answer, optional |
| Consent | checkbox: "Yes, I agree: I am sharing this voluntarily, it contains no names or phone numbers, and I understand it will be reviewed and used anonymously at area level in a college safety project." |

Settings: **do not collect email addresses**, and **do not add a free-text "details" question** (data you do not collect cannot leak).
Put at the top: voluntary, anonymous, not an emergency service (call 112), how to ask for removal. Then:
```bash
python -m training.community_import --input form_responses.csv
```
Only responses with consent are imported; each becomes a row in the same review sheet (nothing is included until a person reviews it).

### Why a normal run finds only a handful, and how to reach 2025-2026
A feed shows only the newest ~60 stories, so one run sees a few days of news and, after the crime-keyword filter, a handful
of candidates. (Running it weekly from now only adds new weeks: it does not go back through 2025-2026.) Read the table the
collector prints at the end of every run: it shows, for each feed, where the stories went
(`old/odd` = outside the dates or undated, `no crime word`, `cyber`, `known` = already in the sheet, `other dist.` = statewide
story not about your districts, `NEW`). That tells you whether the problem is the feed, the filter or the dates.

To go back in time, in order of effort:
1. **Archived copies of the same publisher feeds (recommended first).** The Internet Archive keeps saved copies of feeds; reading
   them brings back the headlines that were on the feed in 2025-2026. Try one quarter first:
   `python -m training.news_collect --from 2025-01-01 --to 2025-03-31 --wayback`
   It reads one saved copy every 2 days (`--wayback-step`), at most 300 per feed per run (`--max-snapshots`), politely, and the
   publisher's robots.txt is still checked. It is slow: run quarter-sized date ranges one at a time (about 45 copies per feed
   at the default interval). A range that would exceed the cap is truncated; choose smaller date ranges to cover the rest.
   Repeating the same range is safe and skips candidate links already collected, but does not automatically advance to later
   archive copies. Not every day was saved, so expect gaps: say so in your report.
2. **Google News month-by-month search** (`--backfill`): headlines and links only; read Google's terms first; the robots.txt check
   skips it if it is not allowed.
3. **By hand:** use the search box on each outlet's website (for example "Chengalpattu chain snatching") and add rows to the sheet.
4. **The community form**, and the police press pages, read by hand.
Everything found this way goes through the same human review, so a wrong keyword or a duplicate costs only a few seconds.

## 4. Step by step
```bash
cd ai-service
# 0. Once: the complete place list for the three districts from OpenStreetMap
python -m training.build_gazetteer

# 1. Collect candidates (safe to repeat: it only ADDS rows and never touches your review columns)
python -m training.news_collect --from 2025-01-01 --to 2026-12-31
#    -> data/news/candidates.csv

# 2. Review (section 5). Easiest for a team: upload candidates.csv to Google Sheets, review together,
#    download as CSV and replace the file. Keep the header row unchanged.

# 3. Build the dataset (add --allow-unlisted only if a place is missing from the list)
python -m training.news_build --from 2025-01-01 --to 2026-12-31
python -m training.news_coverage        # which areas still have no data?
#    -> data/processed/incidents.csv  +  incidents.csv.meta.json (dataset card)  +  data/news/rejected.csv

# 4. Restart the AI service and open http://localhost:8000/model-info : it should say "Media reported ..."
```
Sharing with teammates: keep `data/news/candidates.csv` **private**: it holds other publishers' headlines and links, and e.g. the Times of India's RSS terms allow personal use only and forbid hosting or aggregating their feeds. It is git-ignored; share it through a private Google Sheet. Do not publish it, and do not put headlines in your public repo or app. The built dataset in `data/processed/`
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
| `area` | a place from the gazetteer (it must belong to Chennai, Kancheepuram or Chengalpattu district) |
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
