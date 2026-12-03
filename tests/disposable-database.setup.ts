import { disposableDatabaseRequested, verifyDisposableDatabase } from "./disposable-database";

export default async function setup() {
  if (disposableDatabaseRequested) await verifyDisposableDatabase();
}
