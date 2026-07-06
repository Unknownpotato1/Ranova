// Test the capture endpoint with a synthetic run path.
// Run with: bun run scripts/test-capture.ts

const userId = "u_test_" + Math.random().toString(36).slice(2, 8);
const lat = 37.7749, lng = -122.4194;
const sideM = 500;
const dLat = sideM / 111000;
const dLng = sideM / (111000 * Math.cos(lat * Math.PI / 180));
const corners = [
  [lat - dLat / 2, lng - dLng / 2],
  [lat - dLat / 2, lng + dLng / 2],
  [lat + dLat / 2, lng + dLng / 2],
  [lat + dLat / 2, lng - dLng / 2],
  [lat - dLat / 2, lng - dLng / 2],
];
const path: Array<{lat: number; lng: number; timestamp: number; accuracy: number}> = [];
let t = Date.now() - 200000;
const samplesPerSide = 20;
const sampleMs = Math.round((sideM / samplesPerSide) / 4 * 1000);
for (let i = 0; i < corners.length - 1; i++) {
  const a = corners[i], b = corners[i + 1];
  for (let j = 0; j < samplesPerSide; j++) {
    const f = j / samplesPerSide;
    path.push({lat: a[0] + (b[0] - a[0]) * f, lng: a[1] + (b[1] - a[1]) * f, timestamp: t, accuracy: 8});
    t += sampleMs;
  }
}
path.push({lat: corners[0][0], lng: corners[0][1], timestamp: t, accuracy: 8});

console.log("Test path:", path.length, "points, first:", path[0], "last:", path[path.length - 1]);

// First create the user
const userRes = await fetch("http://localhost:3000/api/auth/login", {
  method: "POST",
  headers: {"Content-Type": "application/json"},
  body: JSON.stringify({email: `${userId}@test.com`, displayName: "Test Runner"}),
});
const userData = await userRes.json();
console.log("Created user:", userData);

const realUserId = userData.user.id;

// Submit the capture
const res = await fetch("http://localhost:3000/api/capture", {
  method: "POST",
  headers: {"Content-Type": "application/json"},
  body: JSON.stringify({userId: realUserId, path}),
});
const result = await res.json();
console.log("Capture result:", JSON.stringify(result, null, 2));
