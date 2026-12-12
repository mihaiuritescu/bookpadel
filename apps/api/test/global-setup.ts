import mysql from 'mysql2/promise';
import { runMigrations } from '../src/db/migrate.ts';
import { TEST_DATABASE_URL } from './env.ts';

export default async function setup() {
  const url = new URL(TEST_DATABASE_URL);
  const name = url.pathname.slice(1);
  if (!name.endsWith('_test')) throw new Error(`Refusing to wipe "${name}": not a test database.`);
  const connection = await mysql.createConnection(TEST_DATABASE_URL);
  await connection.query(`drop database \`${name}\``);
  await connection.query(`create database \`${name}\``);
  await connection.end();
  await runMigrations(TEST_DATABASE_URL);
}
