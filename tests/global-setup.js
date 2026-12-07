import { makeFixtures } from './fixtures/make-fixtures.mjs';

export default async function globalSetup() {
  await makeFixtures();
}
