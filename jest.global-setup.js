// This file will be used as Jest's globalSetup to run pretest logic before all tests

module.exports = async () => {
  const { execSync } = await import('node:child_process');

  // Build the project
  execSync('yarn run build', { stdio: 'inherit' });

  // Run the pretest setup script
  execSync('yarn ts-node --files src/scripts/pretestSetup.ts', { stdio: 'inherit' });
};
