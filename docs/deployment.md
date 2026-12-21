# Deployment (Azure App Service, free F1 tier)

The server and the built frontend run as **one** ASP.NET Core app: the workflow copies `src/frontend/dist` into `wwwroot`, and `Program.cs` serves it (with an `index.html` fallback) whenever `wwwroot/index.html` exists. SignalR, `/health` and the game share one origin, so no CORS or proxy is needed.

`.github/workflows/ci.yml` runs on every push and pull request: backend tests, frontend lint/test/build, publish. On `main` it also deploys, but only once the repository variable `AZURE_WEBAPP_NAME` exists.

## One-time setup

### 1. Azure account

Use a **personal** Azure account (<https://azure.microsoft.com/free>), not a work subscription. A credit card is required for identity verification; the F1 plan itself costs nothing.

### 2. Create the Web App (Azure portal → *Create a resource* → *Web App*)

| Setting | Value |
|---|---|
| Resource group | new, e.g. `lumenfall` |
| Name | e.g. `lumenfall-<something-unique>` |
| Publish | Code |
| Runtime stack | .NET 10 (LTS) |
| Operating system | Linux |
| Region | West Europe (or nearby) |
| Pricing plan | **Free F1** |

### 3. Configure the app

*Settings → Environment variables → App settings*:

| Name | Value | Why |
|---|---|---|
| `ConnectionStrings__Lumenfall` | `Data Source=/home/data/lumenfall.db` | `/home` is the only storage that survives restarts and deployments. The folder is created at startup. |
| `Persistence__JournalMode` | `DELETE` | `/home` is a network share; SQLite's WAL mode needs shared memory and is unreliable there. |

*Settings → Configuration → General settings*:

- **Web sockets:** On (SignalR falls back to long polling otherwise).
- **Startup command:** `dotnet Lumenfall.Server.dll`
- **SCM Basic Auth Publishing Credentials:** On (required for the publish profile below).

### 4. Connect GitHub

1. In the Web App *Overview*, choose **Download publish profile**.
2. In GitHub: *Settings → Secrets and variables → Actions*:
   - **Secrets** tab: `AZURE_WEBAPP_PUBLISH_PROFILE` = the full contents of the downloaded file.
   - **Variables** tab: `AZURE_WEBAPP_NAME` = the Web App name.
3. *Actions → CI and deploy → Run workflow* (or push to `main`).

The game is then available at the URL shown in the Web App *Overview* (`https://<name>….azurewebsites.net`).

## Free tier limits

- 60 CPU minutes per day, 1 GB memory, 1 GB storage.
- No *Always On*: the app sleeps after about 20 minutes without traffic, so the first visit afterwards takes 10–30 seconds.
- Anyone with the URL can play. Players are identified by a random id in the browser's `localStorage` (no login), with fictional credits only.

## Troubleshooting

- **Logs:** *Monitoring → Log stream* in the portal.
- **Deployment fails with 401:** SCM basic auth is off, or the publish profile is outdated (download it again after resetting).
- **Data lost after a restart:** check that `ConnectionStrings__Lumenfall` points into `/home`.
