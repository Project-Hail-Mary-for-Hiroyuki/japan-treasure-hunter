import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir:'./e2e',fullyParallel:false,workers:1,retries:0,
  use:{baseURL:'http://127.0.0.1:4317',channel:'chrome',viewport:{width:1440,height:1100},trace:'retain-on-failure'},
  webServer:{command:'JTH_DATA_DIR=./test-data NEXT_TELEMETRY_DISABLED=1 npm run start',url:'http://127.0.0.1:4317',reuseExistingServer:false,timeout:30000},
});
