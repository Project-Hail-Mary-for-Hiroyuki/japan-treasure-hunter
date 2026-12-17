import { randomUUID } from 'node:crypto';
import {
  demandBatchInput,
  demandInput,
  type DemandObservation,
  type DemandInput,
} from '../lib/demand';
import { db, sqlite } from './db';
import { demandObservations } from './schema';
import { AppError } from './repository';

function validateDate(value: DemandInput, now: string) {
  if (value.observedDate > now.slice(0, 10)) throw new AppError('未来の確認日は記録できません');
}
function insertOne(value: DemandInput, createdAt: string, existing: { data: DemandObservation }[]) {
  const duplicate = existing.find(
    ({ data }) => JSON.stringify(demandInput.strip().parse(data)) === JSON.stringify(value)
  );
  if (duplicate) return duplicate.data;
  const observation: DemandObservation = { ...value, id: randomUUID(), createdAt };
  db().insert(demandObservations).values({ id: observation.id, data: observation }).run();
  existing.push({ data: observation });
  return observation;
}

export function saveDemandObservation(input: unknown) {
  const value = demandInput.parse(input),
    now = new Date().toISOString();
  validateDate(value, now);
  return sqlite().transaction(() => {
    const existing = db().select().from(demandObservations).all();
    if (existing.length >= 10000) throw new AppError('需要観測は1万件までです');
    return insertOne(value, now, existing);
  })();
}

export function saveDemandObservations(input: unknown) {
  const { items } = demandBatchInput.parse(input),
    now = new Date().toISOString();
  for (const value of items) validateDate(value, now);
  return sqlite().transaction(() => {
    const existing = db().select().from(demandObservations).all();
    const newCount = items.filter(
      (value) =>
        !existing.some(
          ({ data }) => JSON.stringify(demandInput.strip().parse(data)) === JSON.stringify(value)
        )
    ).length;
    if (existing.length + newCount > 10000) throw new AppError('需要観測は1万件までです');
    return items.map((value) => insertOne(value, now, existing));
  })();
}
