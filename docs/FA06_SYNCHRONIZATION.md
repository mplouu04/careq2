# FA-06.2 synchronization matrix

The homepage already renders dynamically, the availability route is dynamic, and the service-role client sends uncached reads. React memoizes clinic branding within a server render. The reproduced stale homepage remained open after the database write, while a fresh navigation read the new hours. Booking had one-time client fetches and erroneously requested slots again when the selected slot changed.

| Mutation | Consumers and refresh |
| --- | --- |
| Clinic hours and open status | Homepage checks the public clinic revision every 30 seconds while visible and refreshes server-rendered content when it changes. Booking and reception date and slot feeds read current hours. |
| Clinic name, logo, address, phone, email | Homepage, help strip, footer, booking confirmation, paired display and admin preview refresh on a changed revision. Legal pages and outgoing emails read current branding when rendered or generated. |
| Doctor working windows, leave and activation | Patient booking refreshes advisory availability for the authenticated patient's previous doctor when the preference is selected. Clinic-first booking remains capacity-based. The reservation transaction rechecks doctor eligibility. Staff authorization checks current activation independently of display refresh. |
| Service activation, name and duration | Booking catalogs refresh every 40 seconds. Dates and slots also exclude inactive services. Existing slots keep their recorded times. New slot creation reads the current service duration. |
| Booking window, lead time, slots and capacity | Patient and receptionist booking refresh dates every 30 seconds and selected-day slots every 15 seconds. An invalid selected slot requires another explicit choice. Final reservation remains transactional. |
| Booking, rescheduling and cancellation | Patient visits, the receptionist appointment list and the selected patient's booking panel refresh every 20 seconds and after successful mutations. Booking and clinical acknowledgement still validate current records on the server. |
| Room destinations, queue transitions and clinical completion | Existing bounded staff queue, tracker and paired display polls read current authorized projections. The tracker hides clinical directions when the feed becomes offline. |
| Assessment drafts, completion and corrections | The actively edited form keeps its local draft and uses its existing save, complete and correction responses. Staff queue views refresh their own projections. Already-open historical snapshots stay stable until revisited. |
| Display pairing and revocation | The paired display authenticates every queue poll. Revocation removes live directions when the next request is denied. Setup and revocation retain their existing server actions. |
| Operational counts and booking timezone | The administrator overview refreshes every 30 seconds. Settings editors keep their unsaved values until save or navigation. |

Relevant polls resume when a tab becomes visible, when the browser reconnects, and on a browser back-forward-cache restore. The clinic revision response has its own no-store header and contains only a fingerprint. A changed fingerprint triggers a Next.js router refresh that preserves client state. Public-read freshness, authenticated projections, and the database mutation checks remain independent.

Doctor schedules are filtered by doctor and clinic date before pagination. Migration 1028 rejects a whole proposed batch when any new window overlaps an active window for that doctor. Back-to-back windows are allowed. Existing duplicate rows remain visible and individually reviewable, with the existing reservation guard on removal. Reception keeps clinic-first capacity rules while patient follow-up checks the previous doctor's individual schedule.
