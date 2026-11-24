import { PrismaClient } from "@prisma/client";
import fs from "fs";
import path from "path";

// Initialize Prisma client with SQLite dev.db
const prisma = new PrismaClient();

async function main() {
  console.log("🔍 Extracting Categories and Brands from source database...");

  // 1. Fetch all Brands
  const brands = await prisma.brand.findMany({
    orderBy: { name: "asc" }
  });
  console.log(`✅ Loaded ${brands.length} Brands`);

  // 2. Fetch all Categories (root and subcategories)
  const categories = await prisma.category.findMany({
    orderBy: [{ parentId: "asc" }, { name: "asc" }]
  });
  console.log(`✅ Loaded ${categories.length} Categories total`);

  const rootCategories = categories.filter(c => !c.parentId);
  const subCategories = categories.filter(c => !!c.parentId);
  console.log(`   - Root Categories: ${rootCategories.length}`);
  console.log(`   - Sub Categories: ${subCategories.length}`);

  // Create seeds output directory
  const seedsDir = path.join(__dirname, "../../prisma/seeds");
  if (!fs.existsSync(seedsDir)) {
    fs.mkdirSync(seedsDir, { recursive: true });
  }

  // 3. Save JSON export
  const exportPayload = {
    exportedAt: new Date().toISOString(),
    stats: {
      brandsCount: brands.length,
      categoriesCount: categories.length,
      rootCategoriesCount: rootCategories.length,
      subCategoriesCount: subCategories.length,
      productCount: 0 // Explicitly 0 products for clean MySQL start
    },
    brands: brands.map(b => ({
      id: b.id,
      name: b.name,
      logoUrl: b.logoUrl,
      isTopBrand: b.isTopBrand,
      createdAt: b.createdAt.toISOString(),
      updatedAt: b.updatedAt.toISOString()
    })),
    rootCategories: rootCategories.map(c => ({
      id: c.id,
      name: c.name,
      imageUrl: c.imageUrl,
      parentId: null,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString()
    })),
    subCategories: subCategories.map(c => ({
      id: c.id,
      name: c.name,
      imageUrl: c.imageUrl,
      parentId: c.parentId,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString()
    }))
  };

  const jsonFilePath = path.join(seedsDir, "categories_brands_data.json");
  fs.writeFileSync(jsonFilePath, JSON.stringify(exportPayload, null, 2), "utf-8");
  console.log(`💾 JSON Export written to: ${jsonFilePath}`);

  // 4. Generate pure MySQL SQL script
  function escapeSql(val: any): string {
    if (val === null || val === undefined) return "NULL";
    if (typeof val === "boolean") return val ? "1" : "0";
    if (typeof val === "number") return String(val);
    const escaped = String(val)
      .replace(/\\/g, "\\\\")
      .replace(/'/g, "\\'")
      .replace(/\r/g, "\\r")
      .replace(/\n/g, "\\n");
    return `'${escaped}'`;
  }

  let sql = `-- =========================================================================
-- GLOWGOODLY — OFFICIAL MYSQL CATEGORIES & BRANDS SEED SCRIPT
-- Generated: ${new Date().toISOString()}
-- Brands: ${brands.length} | Categories: ${categories.length} (Root: ${rootCategories.length}, Sub: ${subCategories.length})
-- Old Product Catalog: 0 items (Clean start for manual product entry)
-- Compatible with: MySQL 5.7+, MySQL 8.0+, MariaDB 10.3+, cPanel / phpMyAdmin
-- =========================================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- -------------------------------------------------------------------------
-- 1. SEED BRANDS (${brands.length} records)
-- -------------------------------------------------------------------------
`;

  // Chunk inserts to avoid SQL packet limits
  const CHUNK_SIZE = 50;

  for (let i = 0; i < brands.length; i += CHUNK_SIZE) {
    const chunk = brands.slice(i, i + CHUNK_SIZE);
    const values = chunk.map(b => 
      `(${escapeSql(b.id)}, ${escapeSql(b.name)}, ${escapeSql(b.logoUrl)}, ${b.isTopBrand ? 1 : 0}, ${escapeSql(b.createdAt.toISOString().slice(0, 19).replace('T', ' '))}, ${escapeSql(b.updatedAt.toISOString().slice(0, 19).replace('T', ' '))})`
    ).join(",\n  ");

    sql += `INSERT INTO \`Brand\` (\`id\`, \`name\`, \`logoUrl\`, \`isTopBrand\`, \`createdAt\`, \`updatedAt\`) VALUES
  ${values}
ON DUPLICATE KEY UPDATE 
  \`name\` = VALUES(\`name\`),
  \`logoUrl\` = VALUES(\`logoUrl\`),
  \`isTopBrand\` = VALUES(\`isTopBrand\`),
  \`updatedAt\` = VALUES(\`updatedAt\`);\n\n`;
  }

  sql += `-- -------------------------------------------------------------------------
-- 2. SEED ROOT CATEGORIES (${rootCategories.length} records)
-- -------------------------------------------------------------------------
`;

  for (let i = 0; i < rootCategories.length; i += CHUNK_SIZE) {
    const chunk = rootCategories.slice(i, i + CHUNK_SIZE);
    const values = chunk.map(c => 
      `(${escapeSql(c.id)}, ${escapeSql(c.name)}, ${escapeSql(c.imageUrl)}, NULL, ${escapeSql(c.createdAt.toISOString().slice(0, 19).replace('T', ' '))}, ${escapeSql(c.updatedAt.toISOString().slice(0, 19).replace('T', ' '))})`
    ).join(",\n  ");

    sql += `INSERT INTO \`Category\` (\`id\`, \`name\`, \`imageUrl\`, \`parentId\`, \`createdAt\`, \`updatedAt\`) VALUES
  ${values}
ON DUPLICATE KEY UPDATE 
  \`name\` = VALUES(\`name\`),
  \`imageUrl\` = VALUES(\`imageUrl\`),
  \`updatedAt\` = VALUES(\`updatedAt\`);\n\n`;
  }

  sql += `-- -------------------------------------------------------------------------
-- 3. SEED SUB CATEGORIES (${subCategories.length} records)
-- -------------------------------------------------------------------------
`;

  for (let i = 0; i < subCategories.length; i += CHUNK_SIZE) {
    const chunk = subCategories.slice(i, i + CHUNK_SIZE);
    const values = chunk.map(c => 
      `(${escapeSql(c.id)}, ${escapeSql(c.name)}, ${escapeSql(c.imageUrl)}, ${escapeSql(c.parentId)}, ${escapeSql(c.createdAt.toISOString().slice(0, 19).replace('T', ' '))}, ${escapeSql(c.updatedAt.toISOString().slice(0, 19).replace('T', ' '))})`
    ).join(",\n  ");

    sql += `INSERT INTO \`Category\` (\`id\`, \`name\`, \`imageUrl\`, \`parentId\`, \`createdAt\`, \`updatedAt\`) VALUES
  ${values}
ON DUPLICATE KEY UPDATE 
  \`name\` = VALUES(\`name\`),
  \`imageUrl\` = VALUES(\`imageUrl\`),
  \`parentId\` = VALUES(\`parentId\`),
  \`updatedAt\` = VALUES(\`updatedAt\`);\n\n`;
  }

  sql += `SET FOREIGN_KEY_CHECKS = 1;
-- End of categories & brands seed script.
`;

  const sqlFilePath = path.join(seedsDir, "mysql_seed_categories_brands.sql");
  fs.writeFileSync(sqlFilePath, sql, "utf-8");
  console.log(`💾 MySQL SQL Script written to: ${sqlFilePath} (${(sql.length / 1024).toFixed(1)} KB)`);
  console.log(`🎉 SUCCESS! Clean MySQL migration data prepared with zero old products and all categories/brands intact.`);
}

main()
  .catch((e) => {
    console.error("❌ Error preparing clean MySQL data:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
