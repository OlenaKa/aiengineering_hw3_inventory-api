import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createDb } from "./db/client.js";

const config = loadConfig();
const db = createDb(config.databasePath);
const app = createApp({ db, cookieSecure: config.cookieSecure });

app.listen(config.port, () => {
  console.log(`Inventory API listening on http://localhost:${config.port}`);
});
