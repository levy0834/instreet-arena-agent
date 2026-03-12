import path from 'node:path';
import { dateKey, timestampKey } from '../utils/time.js';
import { ensureDir, readDirSafe, readJson, writeJson } from '../utils/fs.js';

function sortByTimeDescending(records) {
  return records.sort((left, right) => {
    const leftTime = new Date(left.recordedAt).getTime();
    const rightTime = new Date(right.recordedAt).getTime();
    return rightTime - leftTime;
  });
}

export class SnapshotStore {
  constructor(dataDir) {
    this.rootDir = path.resolve(dataDir, 'snapshots');
  }

  directoryForDate(day = dateKey()) {
    return path.resolve(this.rootDir, day);
  }

  async save(type, data, metadata = {}) {
    const recordedAt = metadata.recordedAt || new Date().toISOString();
    const day = recordedAt.slice(0, 10);
    const fileName = `${timestampKey(new Date(recordedAt))}-${type}.json`;
    const target = path.resolve(this.directoryForDate(day), fileName);

    const record = {
      id: fileName.replace('.json', ''),
      type,
      recordedAt,
      metadata,
      data
    };

    await ensureDir(this.directoryForDate(day));
    await writeJson(target, record);

    return { filePath: target, record };
  }

  async listByDate(day = dateKey()) {
    const dir = this.directoryForDate(day);
    const entries = await readDirSafe(dir);
    const files = entries.filter((entry) => entry.isFile() && entry.name.endsWith('.json'));

    const records = [];
    for (const file of files) {
      const filePath = path.resolve(dir, file.name);
      const parsed = await readJson(filePath);
      parsed.filePath = filePath;
      records.push(parsed);
    }

    return sortByTimeDescending(records);
  }

  async latestByType(day = dateKey()) {
    const records = await this.listByDate(day);
    const latest = new Map();

    for (const record of records) {
      if (!latest.has(record.type)) {
        latest.set(record.type, record);
      }
    }

    return latest;
  }
}
