import { describeSyncStorage } from './contract.ts';
import { MemoryStorage } from './memory.ts';

describeSyncStorage('MemoryStorage', () => ({
  open: () => new MemoryStorage(),
  persistent: false,
}));
