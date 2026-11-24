import { PrismaClient } from "@prisma/client";
import dotenv from "dotenv";

dotenv.config();

const dbUrl = process.env.DATABASE_URL || "file:./dev.db";

function parseDbUrl(urlStr: string) {
  // If discrete DB environment variables are set, prioritize them
  const dbUser = process.env.MYSQL_USER || process.env.DB_USER;
  const dbName = process.env.MYSQL_DATABASE || process.env.DB_NAME;
  if (dbUser && dbName) {
    return {
      host: process.env.MYSQL_HOST || process.env.DB_HOST || "localhost",
      port: parseInt(process.env.MYSQL_PORT || process.env.DB_PORT || "3306", 10),
      user: dbUser,
      password: process.env.MYSQL_PASSWORD || process.env.DB_PASSWORD || "",
      database: dbName,
      connectionLimit: 10,
    };
  }

  if (!urlStr) {
    return {
      host: "localhost",
      port: 3306,
      user: "root",
      password: "",
      database: "glowgoodly_db",
      connectionLimit: 10,
    };
  }

  try {
    // 1. Try regex extraction to handle special characters in password without URL parsing errors
    const match = urlStr.match(/^(?:mysql|mariadb):\/\/([^:]+):?(.*)?@([^:/]+)(?::(\d+))?\/([^?]+)/);
    if (match) {
      const [, user, rawPass, host, portStr, database] = match;
      return {
        host: host || "localhost",
        port: portStr ? parseInt(portStr, 10) : 3306,
        user: decodeURIComponent(user || "root"),
        password: decodeURIComponent(rawPass || ""),
        database: decodeURIComponent(database || "glowgoodly_db"),
        connectionLimit: 10,
      };
    }

    // 2. Standard URL fallback
    const normalized = urlStr.replace(/^mysql:\/\//, "http://").replace(/^mariadb:\/\//, "http://");
    const parsed = new URL(normalized);
    return {
      host: parsed.hostname || "localhost",
      port: parsed.port ? parseInt(parsed.port, 10) : 3306,
      user: decodeURIComponent(parsed.username || "root"),
      password: decodeURIComponent(parsed.password || ""),
      database: parsed.pathname.replace(/^\//, "") || "glowgoodly_db",
      connectionLimit: 10,
    };
  } catch (e) {
    console.warn("⚠️ Failed to parse DATABASE_URL, using default fallback parameters.", e);
    return {
      host: "localhost",
      port: 3306,
      user: "root",
      password: "",
      database: "glowgoodly_db",
      connectionLimit: 10,
    };
  }
}

const prisma = new PrismaClient();

export default prisma;


