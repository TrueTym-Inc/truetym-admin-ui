import nextJest from 'next/jest.js';
import type { Config } from 'jest';

const config: Config = {
  displayName: 'image-library',
  testEnvironment: 'jsdom',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' },
  modulePathIgnorePatterns: ['<rootDir>/.next/'],
  testMatch: ['<rootDir>/src/features/image-library/components/**/__tests__/*.test.tsx'],
};

export default nextJest({ dir: './' })(config);
