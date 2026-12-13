module.exports = {
  testDir: 'tests',
  testMatch: '**/*.spec.cjs',
  timeout: 120000,
  expect: { timeout: 15000 },
  reporter: 'list',
  use: { screenshot: 'only-on-failure' },
};
