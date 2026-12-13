import http from "k6/http";
import { check, sleep } from "k6";

const BASE_URL = (__ENV.BASE_URL || "http://localhost:3000").replace(/\/+$/, "");
const PROFILE = (__ENV.PROFILE || "smoke").toLowerCase();

const PROFILES = {
  smoke: {
    stages: [
      { duration: "5s", target: 5 },
      { duration: "10s", target: 5 },
      { duration: "5s", target: 0 },
    ],
  },
  load: {
    stages: [
      { duration: "15s", target: 20 },
      { duration: "30s", target: 20 },
      { duration: "10s", target: 0 },
    ],
  },
  stress: {
    stages: [
      { duration: "15s", target: 25 },
      { duration: "20s", target: 50 },
      { duration: "15s", target: 50 },
      { duration: "10s", target: 0 },
    ],
  },
  spike: {
    stages: [
      { duration: "5s", target: 5 },
      { duration: "5s", target: 50 },
      { duration: "15s", target: 50 },
      { duration: "5s", target: 5 },
      { duration: "5s", target: 0 },
    ],
  },
};

const selected = PROFILES[PROFILE] || PROFILES.smoke;

export const options = {
  stages: selected.stages,
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<1000", "p(99)<2000"],
  },
  summaryTrendStats: ["avg", "min", "med", "max", "p(90)", "p(95)", "p(99)"],
};

export default function () {
  const responses = http.batch([
    ["GET", `${BASE_URL}/`],
    ["GET", `${BASE_URL}/privacy`],
    ["GET", `${BASE_URL}/terms`],
    ["GET", `${BASE_URL}/api/health/live`],
    ["GET", `${BASE_URL}/manifest.webmanifest`],
  ]);

  check(responses[0], { "GET / -> 200": (r) => r.status === 200 });
  check(responses[1], { "GET /privacy -> 200": (r) => r.status === 200 });
  check(responses[2], { "GET /terms -> 200": (r) => r.status === 200 });
  check(responses[3], { "GET /api/health/live -> 200": (r) => r.status === 200 });
  check(responses[4], { "GET /manifest.webmanifest -> 200": (r) => r.status === 200 });

  sleep(0.5);
}
