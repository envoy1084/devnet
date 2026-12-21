---
"devnet": patch
---

`Module.serve(app, { requestLog: true })` records the method and path of every request the server serves, and `Module.servedRequests(url)` reads them over HTTP from any process, so a test can count what a module's gateway or mock API was asked.
