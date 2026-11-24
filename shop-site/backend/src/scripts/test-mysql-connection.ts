import mysql from "mysql2/promise";
import dotenv from "dotenv";

dotenv.config();

// Resolve connection credentials with flexible fallbacks
const host = process.env.MYSQL_HOST || process.env.DB_HOST || "localhost";
const port = parseInt(process.env.MYSQL_PORT || process.env.DB_PORT || "3306", 10);
const user = process.env.MYSQL_USER || process.env.DB_USER || "root";
const password = process.env.MYSQL_PASSWORD || process.env.DB_PASSWORD || "";
const database = process.env.MYSQL_DATABASE || process.env.DB_NAME || "glowgoodly_db";

async function testConnection() {
  console.log("============================================================");
  console.log("GLOWGOODLY — NON-DESTRUCTIVE MYSQL CONNECTION TEST");
  console.log("============================================================");
  console.log(`Connecting to MySQL server:`);
  console.log(`  Host:     ${host}`);
  console.log(`  Port:     ${port}`);
  console.log(`  User:     ${user}`);
  console.log(`  Database: ${database}`);
  console.log(`  Password: ${password ? "******** (Set)" : "(Empty)"}`);
  console.log("------------------------------------------------------------");

  const startTime = Date.now();
  let connection: mysql.Connection | null = null;

  try {
    connection = await mysql.createConnection({
      host,
      port,
      user,
      password,
      database,
      connectTimeout: 8000,
    });

    const latency = Date.now() - startTime;
    console.log(`✅ Connection established successfully in ${latency}ms!`);

    // 1. Query Server Version
    const [verRows]: any = await connection.query("SELECT VERSION() as version, NOW() as serverTime");
    const serverVersion = verRows?.[0]?.version || "Unknown";
    const serverTime = verRows?.[0]?.serverTime || "Unknown";
    console.log(`   MySQL Server Version: ${serverVersion}`);
    console.log(`   Remote Server Time:   ${serverTime}`);

    // 2. Query Character Set
    const [charsetRows]: any = await connection.query(
      "SHOW VARIABLES WHERE Variable_name IN ('character_set_database', 'collation_database')"
    );
    const charsetMap: Record<string, string> = {};
    charsetRows.forEach((r: any) => { charsetMap[r.Variable_name] = r.Value; });
    console.log(`   Database Charset:     ${charsetMap.character_set_database || "utf8mb4"}`);
    console.log(`   Database Collation:   ${charsetMap.collation_database || "utf8mb4_unicode_ci"}`);

    // 3. Inspect Existing Tables (Read-Only)
    const [tableRows]: any = await connection.query("SHOW TABLES");
    const tableNames: string[] = tableRows.map((r: any) => Object.values(r)[0]);
    console.log(`   Existing Tables:      ${tableNames.length} tables found`);
    if (tableNames.length > 0) {
      console.log(`   Table Names:          ${tableNames.join(", ")}`);
    }

    console.log("------------------------------------------------------------");
    console.log("🎉 VERIFICATION RESULT: PASS — Target MySQL database is reachable, authenticated, and ready.");
    console.log("============================================================");
  } catch (err: any) {
    console.error("------------------------------------------------------------");
    console.error("❌ CONNECTION FAILED:", err?.message || err?.code || String(err));
    if (err.code === "ECONNREFUSED") {
      console.error("👉 Reason: Connection refused. Check if MySQL server is running and accessible on port", port);
    } else if (err.code === "EACCES") {
      console.error("👉 Reason: Socket access / network permission blocked (EACCES). Verify host IP and firewall rules for port", port);
    } else if (err.code === "ER_ACCESS_DENIED_ERROR") {
      console.error("👉 Reason: Access denied for user", user, ". Please verify MySQL username and password.");
    } else if (err.code === "ER_BAD_DB_ERROR") {
      console.error(`👉 Reason: Database '${database}' does not exist on the MySQL server. Create it in cPanel / phpMyAdmin first.`);
    } else if (err.code === "ETIMEDOUT") {
      console.error("👉 Reason: Connection timed out. Ensure Remote MySQL access is allowed in your cPanel / hosting firewall for your IP.");
    }
    console.error("============================================================");
    process.exit(1);
  } finally {
    if (connection) {
      await connection.end();
    }
  }
}

testConnection();
