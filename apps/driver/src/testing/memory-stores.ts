// The phone's stores in memory, for tests that have no phone: a
// component's, and the wiring's. What the SQLite stores do with the same
// calls is their own tests' (storage/__tests__).
import type { CommandQueueStore, QueueEntry } from "@waste/driver-app/command-queue"
import type { MessageOutboxStore, UnsentMessage } from "@waste/driver-app/message-outbox"
import { EMPTY_SNAPSHOT, type ReadSnapshot, type ReadSnapshotStore } from "@waste/driver-app/read-snapshot"

export function memoryQueue(deviceId = "test-device"): CommandQueueStore & { rows: () => QueueEntry[] } {
  const rows = new Map<string, QueueEntry>()
  return {
    deviceId,
    list: async () => [...rows.values()].sort((a, b) => (a.command.id < b.command.id ? -1 : 1)),
    put: async (entry) => {
      rows.set(entry.command.id, entry)
    },
    remove: async (ids) => {
      for (const id of ids) rows.delete(id)
    },
    close: () => undefined,
    rows: () => [...rows.values()],
  }
}

export function memoryMessages(): MessageOutboxStore & { rows: () => UnsentMessage[] } {
  const rows = new Map<string, UnsentMessage>()
  const inOrder = () => [...rows.values()].sort((a, b) => (a.id < b.id ? -1 : 1))
  return {
    list: async () => inOrder(),
    put: async (message) => {
      rows.set(message.id, message)
    },
    remove: async (id) => {
      rows.delete(id)
    },
    close: () => undefined,
    rows: inOrder,
  }
}

export function memorySnapshot(): ReadSnapshotStore {
  const kept = new Map<string, ReadSnapshot>()
  return {
    read: async (owner) => kept.get(owner) ?? EMPTY_SNAPSHOT,
    write: async (owner, snapshot) => {
      kept.set(owner, snapshot)
    },
    forget: async (owner) => {
      kept.delete(owner)
    },
    close: () => undefined,
  }
}
