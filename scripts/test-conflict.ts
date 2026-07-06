// Test conflict resolution: a second runner captures a loop that overlaps
// an existing territory.
// Run with: bun run scripts/test-conflict.ts

async function createAndCapture(email: string, displayName: string, lat: number, lng: number, sideM: number) {
  // Create user
  const userRes = await fetch("http://localhost:3000/api/auth/login", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({email, displayName}),
  });
  const userData = await userRes.json();
  const userId = userData.user.id;

  // Build path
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
  let t = Date.now() - 300000;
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

  // Submit
  const res = await fetch("http://localhost:3000/api/capture", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({userId, path}),
  });
  return await res.json();
}

// Runner 1 captures a 500m square at SF
console.log("=== Runner 1: Alice captures a 500m square at SF ===");
const r1 = await createAndCapture("alice@test.com", "Alice", 37.7749, -122.4194, 500);
console.log(JSON.stringify(r1, null, 2));

// Runner 2 captures a 500m square OFFSET by 200m — overlaps Alice's territory
console.log("\n=== Runner 2: Bob captures a 500m square offset 200m east (overlaps Alice) ===");
const r2 = await createAndCapture("bob@test.com", "Bob", 37.7749, -122.4169, 500); // ~270m east
console.log(JSON.stringify(r2, null, 2));

// Check the leaderboard
console.log("\n=== Leaderboard after conflict ===");
const lb = await fetch("http://localhost:3000/api/leaderboard").then(r => r.json());
for (const u of lb.leaderboard.filter((u: any) => u.email?.endsWith("@test.com"))) {
  console.log(`  ${u.displayName}: ${u.totalAreaKm2.toFixed(5)} km²`);
}
