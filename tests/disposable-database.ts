export const disposableDatabaseRequested = Boolean(process.env.CAREQ_TEST_DATABASE_TOKEN);

export function disposableDatabaseTarget() {
  const token = process.env.CAREQ_TEST_DATABASE_TOKEN;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const endpoint = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://invalid");
  if (!token || !/^[a-f0-9]{64}$/.test(token) || !key ||
      endpoint.protocol !== "http:" || endpoint.hostname !== "127.0.0.1" ||
      endpoint.username || endpoint.password || endpoint.pathname !== "/" ||
      endpoint.search || endpoint.hash || endpoint.port === "54321") {
    throw new Error("Configure a verified disposable CareQ database before running fixture-writing tests.");
  }
  return { endpoint, key, token };
}

/** The RPC is installed only by the disposable fixture provisioner, never by migrations. */
export async function verifyDisposableDatabase() {
  const { endpoint, key, token } = disposableDatabaseTarget();
  const response = await fetch(new URL("/rest/v1/rpc/careq_verify_test_database", endpoint), {
    method: "POST",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ expected_token: token }),
    redirect: "error",
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok || await response.json() !== true) {
    throw new Error("The database did not verify its disposable fixture marker.");
  }
}
