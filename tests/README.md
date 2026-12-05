# API tests

End-to-end checks against an app that is **already deployed**, always through Nginx,
like a browser would. They use the real database, Nginx and both services, so they
catch problems the unit tests can't (the unit tests use a fake database).

The Jenkins pipeline runs them after every deploy (stage **API tests**). If one fails,
Jenkins rolls the app back to the previous version.

Run them yourself against the lab cluster:

```bash
docker build -t api-tests tests
docker run --rm -e BASE_URL=http://192.168.1.82 api-tests
```

| File | What it checks |
|------|----------------|
| `api/smoke.test.js` | Dashboard, inventory and alert service answer; metrics are not public |
| `api/items.test.js` | Create, list, adjust, low stock, delete, and the item name rules |
| `api/limits.test.js` | Numbers too large for the database are refused with 400 |

Every test that creates an item deletes it again, so the database is left as it was.
