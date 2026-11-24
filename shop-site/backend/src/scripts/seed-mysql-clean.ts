import mysql from "mysql2/promise";
import fs from "fs";
import path from "path";
import dotenv from "dotenv";

dotenv.config();

const host = process.env.MYSQL_HOST || process.env.DB_HOST || "localhost";
const port = parseInt(process.env.MYSQL_PORT || process.env.DB_PORT || "3306", 10);
const user = process.env.MYSQL_USER || process.env.DB_USER || "root";
const password = process.env.MYSQL_PASSWORD || process.env.DB_PASSWORD || "";
const database = process.env.MYSQL_DATABASE || process.env.DB_NAME || "glowgoodly_db";

async function seedCleanMySQL() {
  console.log("============================================================");
  console.log("GLOWGOODLY — SEED CLEAN MYSQL DATABASE (CATEGORIES & BRANDS)");
  console.log("============================================================");
  console.log(`Target: ${user}@${host}:${port}/${database}`);

  const sqlFilePath = path.join(__dirname, "../../prisma/seeds/mysql_seed_categories_brands.sql");
  if (!fs.existsSync(sqlFilePath)) {
    console.error("❌ SQL seed file not found. Run 'npx tsx src/scripts/prepare-clean-mysql.ts' first.");
    process.exit(1);
  }

  const sqlContent = fs.readFileSync(sqlFilePath, "utf-8");
  console.log(`Loaded SQL seed file: ${sqlFilePath} (${(sqlContent.length / 1024).toFixed(1)} KB)`);

  let connection: mysql.Connection | null = null;

  try {
    connection = await mysql.createConnection({
      host,
      port,
      user,
      password,
      database,
      multipleStatements: true,
      connectTimeout: 10000,
    });

    console.log("Connected to MySQL server. Executing Categories & Brands seed queries...");

    // Execute the seed statements with multipleStatements: true
    await connection.query(sqlContent);

    // Verify record counts in target database
    const [brandCountRows]: any = await connection.query("SELECT COUNT(*) as count FROM `Brand`");
    const [catCountRows]: any = await connection.query("SELECT COUNT(*) as count FROM `Category`");
    const [rootCatCountRows]: any = await connection.query("SELECT COUNT(*) as count FROM `Category` WHERE `parentId` IS NULL");
    const [subCatCountRows]: any = await connection.query("SELECT COUNT(*) as count FROM `Category` WHERE `parentId` IS NOT NULL");
    const [productCountRows]: any = await connection.query("SELECT COUNT(*) as count FROM `Product`").catch(() => [[{ count: 0 }]]);

    console.log("------------------------------------------------------------");
    console.log("🎉 SEED COMPLETED SUCCESSFULLY!");
    console.log(`   Brands Seeded:          ${brandCountRows[0].count}`);
    console.log(`   Categories Seeded:      ${catCountRows[0].count}`);
    console.log(`     - Root Categories:    ${rootCatCountRows[0].count}`);
    console.log(`     - Sub Categories:     ${subCatCountRows[0].count}`);
    console.log(`   Products in Catalog:    ${productCountRows[0].count} (Clean Start)`);
    console.log("============================================================");
  } catch (err: any) {
    console.error("❌ MySQL Seed Error:", err.message);
    process.exit(1);
  } finally {
    if (connection) {
      await connection.end();
    }
  }
}

seedCleanMySQL();
