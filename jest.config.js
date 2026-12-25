module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'jsdom',
  // React na serveri (react-dom/server) potrebuje v jsdom verziu pre Node.
  testEnvironmentOptions: { customExportConditions: ['node', 'node-addons'] },
  setupFilesAfterEnv: ['@testing-library/jest-dom'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
};
