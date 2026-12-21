import { describe, it } from 'vitest';
import { memoryStore, storeConformance } from './index';

describe('memoryStore', () => {
  for (const testCase of storeConformance(() => memoryStore())) {
    it(testCase.name, () => testCase.run());
  }
});
