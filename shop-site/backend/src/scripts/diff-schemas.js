const fs = require("fs");
const path = require("path");

const sqliteSchema = fs.readFileSync(path.join(__dirname, "../../prisma/schema.prisma"), "utf8");
const mysqlSchema = fs.readFileSync(path.join(__dirname, "../../prisma/schema.mysql.prisma"), "utf8");

function parseModels(schemaText) {
  const models = {};
  const modelRegex = /model\s+(\w+)\s+{([^}]+)}/g;
  let match;
  while ((match = modelRegex.exec(schemaText)) !== null) {
    const modelName = match[1];
    const body = match[2];
    const lines = body.split("\n")
      .map(l => l.trim())
      .filter(l => l && !l.startsWith("//") && !l.startsWith("@@"));
    
    const fields = {};
    for (const line of lines) {
      const parts = line.split(/\s+/);
      if (parts.length >= 2) {
        fields[parts[0]] = parts[1];
      }
    }
    models[modelName] = fields;
  }
  return models;
}

const sqliteModels = parseModels(sqliteSchema);
const mysqlModels = parseModels(mysqlSchema);

console.log("=== SCHEMA COMPARISON: SQLite vs MySQL ===");
console.log(`SQLite Models Count: ${Object.keys(sqliteModels).length}`);
console.log(`MySQL Models Count: ${Object.keys(mysqlModels).length}`);

const sqliteKeys = Object.keys(sqliteModels).sort();
const mysqlKeys = Object.keys(mysqlModels).sort();

const missingInMysql = sqliteKeys.filter(k => !mysqlModels[k]);
const missingInSqlite = mysqlKeys.filter(k => !sqliteModels[k]);

console.log("Missing in MySQL:", missingInMysql.length ? missingInMysql : "None (100% covered)");
console.log("Additional in MySQL:", missingInSqlite.length ? missingInSqlite : "None");

// Check field differences
let hasFieldMismatch = false;
for (const model of sqliteKeys) {
  if (mysqlModels[model]) {
    const sFields = Object.keys(sqliteModels[model]);
    const mFields = Object.keys(mysqlModels[model]);
    
    const missingFieldsInMysql = sFields.filter(f => !mysqlModels[model][f]);
    if (missingFieldsInMysql.length > 0) {
      console.log(`[!] Model ${model} is missing fields in MySQL:`, missingFieldsInMysql);
      hasFieldMismatch = true;
    }
  }
}

if (!hasFieldMismatch) {
  console.log("✅ All SQLite fields exist in MySQL schema without omission.");
}
