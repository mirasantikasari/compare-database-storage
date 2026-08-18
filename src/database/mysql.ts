import mysql from "mysql2/promise";
import { env } from "../config/env";

export const pool = mysql.createPool({
  host: env.db.host,
  port: env.db.port,
  user: env.db.user,
  password: env.db.password,
  // Omitted entirely (not just left undefined) when unset: MySQL validates access to a
  // named default database as part of the connection handshake itself, so a wrong/inaccessible
  // DB_DATABASE would break every connection — including fully-qualified queries that never
  // needed a default schema in the first place.
  ...(env.db.database ? { database: env.db.database } : {}),
  waitForConnections: true,
  connectionLimit: 10,
});
