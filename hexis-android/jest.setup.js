// Jest setup file
// Extended matchers are automatically available in @testing-library/react-native

// Mock react-native-mmkv
jest.mock('react-native-mmkv', () => ({
  MMKV: jest.fn(),
  createMMKV: jest.fn(() => ({
    set: jest.fn(),
    getString: jest.fn(),
    remove: jest.fn(),
    contains: jest.fn(() => false),
  })),
}));
