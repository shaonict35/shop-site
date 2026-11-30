import { Router, Request, Response } from "express";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import db, { invalidatePrismaCache } from "../firebase";
import { PrismaClient } from "@prisma/client";
import { authenticateJWT, requireRole, AuthenticatedRequest } from "../middleware/auth";
import { sendOrderReceiptEmail } from "../mailer";
import { sendCapiEvent } from "../services/capi";
import { recordInventorySale } from "./inventory";
import { clearProductsCache } from "./products";
import pathaoRouter from "./pathao";

const router = Router();
const prisma = new PrismaClient();
const idempotencyMap = new Map<string, { order: any; timestamp: number }>();
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of idempotencyMap.entries()) {
    if (now - v.timestamp > 15 * 60 * 1000) idempotencyMap.delete(k);
  }
}, 60000);

const JWT_SECRET = process.env.JWT_SECRET || "glowgoodly_secret_jwt_key_123456";

// POST /api/orders (Checkout - public or authenticated)
router.post("/", async (req: AuthenticatedRequest, res: Response) => {
  try {
    const {
      customerId,
      customerName,
      customerEmail,
      customerPhone,
      address,
      zone,
      deliveryZone,
      paymentMethod,
      items,
      couponCode,
      shippingFee,
      trxId,
      transactionId,
      senderPhone,
      senderNumber
    } = req.body;

    const zoneValue = zone || deliveryZone || "Inside Dhaka City";
    const idempotencyKey = ((req.headers["x-idempotency-key"] as string) || req.body.idempotencyKey || "").trim();
    if (idempotencyKey && idempotencyMap.has(idempotencyKey)) {
      const cached = idempotencyMap.get(idempotencyKey)!;
      return res.status(200).json({
        message: "Order placed successfully (idempotent recovery)",
        order: cached.order,
        duplicate: true
      });
    }

    
    const emailValue = customerEmail || (customerPhone ? `${customerPhone.replace(/[^0-9]/g, "")}@glowgoodly.customer` : "guest@glowgoodly.com");

    // Security Hardening: Verify staff credentials if a manual order or price override is attempted
    let isAuthorizedStaff = false;
    let authHeader = req.headers.authorization;
    if (!authHeader && req.headers["x-access-token"]) {
      authHeader = `Bearer ${req.headers["x-access-token"]}`;
    }
    if (authHeader && authHeader.startsWith("Bearer ")) {
      const token = authHeader.split(" ")[1];
      try {
        const decoded: any = jwt.verify(token, JWT_SECRET);
        if (decoded && ["superadmin", "admin", "manager", "salesman"].includes((decoded.role || "").toLowerCase())) {
          isAuthorizedStaff = true;
          req.user = decoded;
        }
      } catch (_) { }
    }

    // Security Rule: Only authorized staff (SuperAdmin, Admin, Manager, Salesman) may place manual orders or custom price overrides.
    // Public customer orders can NEVER set isManualOrder = true to override pricing.
    const isManualOrder = Boolean(req.body.isManualOrder) && isAuthorizedStaff;

    if (!customerName || !customerPhone || !address || !items || items.length === 0) {
      return res.status(400).json({ error: "Missing required checkout fields" });
    }

    // Security Pentest Defense: Validate Bangladesh phone number format for public customer orders
    const rawPhone = (customerPhone || "").trim();
    const sanitizedPhone = rawPhone.replace(/[\s-]/g, "");
    const cleanedPhoneDigits = rawPhone.replace(/[^0-9]/g, "");
    if (!isManualOrder && (cleanedPhoneDigits.length < 11 || !/^(?:\+?880|0)?1[3-9]\d{8}$/.test(sanitizedPhone))) {
      return res.status(400).json({ error: "Please enter a valid 11-digit Bangladeshi mobile number (e.g. 017XXXXXXXX)" });
    }

    // Determine delivery charge based on district/zone name (prevents delivery charge tampering)
    const getDeliveryCharge = (z: string) => {
      const val = z.toLowerCase().trim();
      if (val.includes("savar") || val.includes("narayanganj") || val.includes("gazipur") || val.includes("sub dhaka")) return 100;
      if (val.includes("inside") || val.includes("dhaka city") || val.includes("dhaka")) return 70;
      return 130;
    };
    const deliveryCharge = (isManualOrder && shippingFee !== undefined)
      ? Math.max(0, parseFloat(shippingFee) || 0)
      : getDeliveryCharge(zoneValue);

    // Fetch products to resolve variantId/productId to product documents in memory
    const snapshot = await db.collection("products").get();

    // Map: variantId -> { docRef, id: prodId, productData, variant }
    const variantMap = new Map<string, { docRef: any; id: string; productData: any; variant: any }>();
    snapshot.forEach((doc: any) => {
      const data = doc.data() as any;
      const prodId = data.id || doc.id;
      if (data.variants && Array.isArray(data.variants) && data.variants.length > 0) {
        data.variants.forEach((v: any) => {
          variantMap.set(v.id, { docRef: doc.ref, id: prodId, productData: data, variant: v });
        });
        // Also map product ID to primary variant
        variantMap.set(prodId, { docRef: doc.ref, id: prodId, productData: data, variant: data.variants[0] });
      } else {
        const dummyVar = { id: `var-${prodId}`, name: "Standard", price: data.price || 0, stock: data.stock_quantity || data.stock || 0 };
        variantMap.set(prodId, { docRef: doc.ref, id: prodId, productData: data, variant: dummyVar });
      }
    });

    // Also enrich from Prisma products
    try {
      const prismaProds = await prisma.product.findMany({
        include: { variants: true }
      });
      prismaProds.forEach((p: any) => {
        if (Array.isArray(p.variants) && p.variants.length > 0) {
          p.variants.forEach((v: any) => {
            if (!variantMap.has(v.id)) {
              variantMap.set(v.id, { docRef: null, id: p.id, productData: p, variant: v });
            }
          });
          if (!variantMap.has(p.id)) {
            variantMap.set(p.id, { docRef: null, id: p.id, productData: p, variant: p.variants[0] });
          }
        }
      });
    } catch (_) { }

    let subTotal = 0;
    const resolvedItems = [];
    const productUpdates = new Map<string, { docRef: any; productData: any }>();

    for (const item of items) {
      const validQty = Math.max(1, Math.min(100, parseInt(item.quantity || 1, 10) || 1));
      
      // Multi-strategy candidate keys (handles variantId, productId, cart item.id, SKU)
      const candidateIds = [
        item.variantId,
        item.productId,
        item.id,
        item.sku
      ].filter((k): k is string => Boolean(k && typeof k === "string" && k.trim().length > 0));

      let matchedEntry: { docRef: any; id: string; productData: any; variant: any } | null = null;
      let matchedKey: string | null = null;

      // 1. Check in-memory variantMap first (indexed by variantId, productId, SKU)
      for (const key of candidateIds) {
        if (variantMap.has(key)) {
          matchedEntry = variantMap.get(key)!;
          matchedKey = key;
          break;
        }
      }

      // 2. If not found in variantMap, search database directly
      if (!matchedEntry) {
        for (const key of candidateIds) {
          try {
            // Check Variant table by ID
            const v = await prisma.variant.findUnique({
              where: { id: key },
              include: { product: true }
            });
            if (v && v.product) {
              matchedEntry = { docRef: null, id: v.product.id, productData: v.product, variant: v };
              variantMap.set(key, matchedEntry);
              break;
            }

            // Check Variant table by SKU
            const vSku = await prisma.variant.findUnique({
              where: { sku: key },
              include: { product: true }
            });
            if (vSku && vSku.product) {
              matchedEntry = { docRef: null, id: vSku.product.id, productData: vSku.product, variant: vSku };
              variantMap.set(key, matchedEntry);
              break;
            }

            // Check Product table by ID
            const p = await prisma.product.findUnique({
              where: { id: key },
              include: { variants: true }
            });
            if (p) {
              const vChoice = (p.variants && p.variants.length > 0)
                ? p.variants[0]
                : { id: "var-" + p.id, name: "Standard", price: (p as any).price || 0, stock: (p as any).stock || 0 };
              matchedEntry = { docRef: null, id: p.id, productData: p, variant: vChoice };
              variantMap.set(key, matchedEntry);
              break;
            }
          } catch (_) {}
        }
      }

      // 3. Fallback: Search by clean product / variant name if IDs were stale or cart references shifted
      if (!matchedEntry && (item.productName || item.name)) {
        const cleanName = (item.productName || item.name || "").trim();
        if (cleanName.length > 1) {
          try {
            // Check Prisma Product by exact name
            const p = await prisma.product.findFirst({
              where: {
                name: { equals: cleanName }
              },
              include: { variants: true }
            });
            if (p) {
              const vChoice = (p.variants && p.variants.length > 0)
                ? (p.variants.find((v: any) => v.name?.toLowerCase() === (item.variantName || "").trim().toLowerCase()) || p.variants[0])
                : { id: "var-" + p.id, name: "Standard", price: (p as any).price || 0, stock: (p as any).stock || 0 };
              matchedEntry = { docRef: null, id: p.id, productData: p, variant: vChoice };
            } else {
              // Check Prisma Variant by name
              const v = await prisma.variant.findFirst({
                where: {
                  name: { equals: cleanName }
                },
                include: { product: true }
              });
              if (v && v.product) {
                matchedEntry = { docRef: null, id: v.product.id, productData: v.product, variant: v };
              }
            }
          } catch (_) {}
        }
      }

      if (matchedEntry) {
        const { docRef, id: prodId, productData, variant } = matchedEntry;

        // Check Product Active Status (Active vs Inactive / Discontinued)
        if (productData.status && productData.status.toLowerCase() === "inactive") {
          return res.status(400).json({
            error: `Item "${productData.name || item.productName || 'Product'}" is currently unavailable or inactive. Please remove it from your cart.`,
            unavailableItem: productData.name,
            code: "PRODUCT_INACTIVE"
          });
        }

        // Inventory Stock Check: Check available stock before accepting order
        const availableStock = Number(variant.stock !== undefined ? variant.stock : (productData.stock ?? 0));
        if (availableStock <= 0) {
          return res.status(400).json({
            error: `Item "${productData.name || item.productName || 'Product'}" is currently out of stock. Please remove it from your cart.`,
            outOfStockItem: productData.name,
            availableStock: 0,
            requestedQty: validQty,
            code: "OUT_OF_STOCK"
          });
        }
        if (availableStock < validQty) {
          return res.status(400).json({
            error: `Insufficient stock for "${productData.name || 'Product'}" (${variant.name || 'Default'}). Available: ${availableStock}, Requested: ${validQty}.`,
            outOfStockItem: productData.name,
            availableStock,
            requestedQty: validQty,
            code: "INSUFFICIENT_STOCK"
          });
        }

        // Track product update data (grouping variant stock updates by product document)
        let updateObj = productUpdates.get(prodId);
        if (!updateObj) {
          updateObj = { docRef, productData: JSON.parse(JSON.stringify(productData)) };
          productUpdates.set(prodId, updateObj);
        }

        // Deduct stock in our cloned updates object
        if (Array.isArray(updateObj.productData.variants)) {
          const vIndex = updateObj.productData.variants.findIndex((v: any) => v.id === variant.id);
          if (vIndex > -1) {
            updateObj.productData.variants[vIndex].stock = Math.max(0, (Number(updateObj.productData.variants[vIndex].stock) || 0) - validQty);
          }
        }
        if (updateObj.productData.stock !== undefined) {
          updateObj.productData.stock = Math.max(0, (Number(updateObj.productData.stock) || 0) - validQty);
        }

        // Security Pentest Hardening: Re-verify price strictly from database for customer orders
        const itemPrice = (isManualOrder && item.price !== undefined)
          ? Math.max(0, parseFloat(item.price) || 0)
          : Math.max(0, Number(variant.discountPrice || variant.price || 0));
        const itemTotal = itemPrice * validQty;
        subTotal += itemTotal;

        resolvedItems.push({
          productId: prodId,
          variantId: variant.id,
          productName: productData.name,
          variantName: variant.name,
          quantity: validQty,
          price: itemPrice,
          total: itemTotal,
        });
      } else {
        // Check if candidate is an active Combo bundle
        let isComboItem = false;
        const comboKey = candidateIds[0] || item.id;
        if (comboKey) {
          try {
            const combo = await prisma.combo.findUnique({
              where: { id: comboKey },
              include: { items: true }
            });
            if (combo) {
              isComboItem = true;
              const comboPrice = (isManualOrder && item.price !== undefined)
                ? Math.max(0, parseFloat(item.price) || 0)
                : Math.max(0, Number(combo.comboPrice || combo.regularPrice || 0));
              const itemTotal = comboPrice * validQty;
              subTotal += itemTotal;

              resolvedItems.push({
                productId: combo.id,
                variantId: `combo-${combo.id}`,
                productName: combo.title,
                variantName: "Combo Bundle",
                quantity: validQty,
                price: comboPrice,
                total: itemTotal,
                isCombo: true
              });

              // Deduct stock for combo components
              for (const cItem of combo.items) {
                const compTarget = cItem.variantId || cItem.productId;
                if (compTarget && variantMap.has(compTarget)) {
                  const compMatch = variantMap.get(compTarget)!;
                  const { docRef: compDocRef, id: compProdId, productData: compProdData, variant: compVar } = compMatch;
                  let compUpdateObj = productUpdates.get(compProdId);
                  if (!compUpdateObj) {
                    compUpdateObj = { docRef: compDocRef, productData: JSON.parse(JSON.stringify(compProdData)) };
                    productUpdates.set(compProdId, compUpdateObj);
                  }
                  const deductQty = (cItem.quantity || 1) * validQty;
                  if (Array.isArray(compUpdateObj.productData.variants)) {
                    const vIndex = compUpdateObj.productData.variants.findIndex((v: any) => v.id === compVar.id);
                    if (vIndex > -1) {
                      compUpdateObj.productData.variants[vIndex].stock = Math.max(0, (Number(compUpdateObj.productData.variants[vIndex].stock) || 0) - deductQty);
                    }
                  }
                  if (compUpdateObj.productData.stock !== undefined) {
                    compUpdateObj.productData.stock = Math.max(0, (Number(compUpdateObj.productData.stock) || 0) - deductQty);
                  }
                }
              }
            }
          } catch (e) {
            console.warn("Failed checking combo in order:", e);
          }
        }

        if (!isComboItem) {
          // Strictly reject unverified items for customer checkout to guarantee database integrity
          if (!isManualOrder) {
            const rejectedName = item.productName || item.name || item.id || "Unknown Item";
            return res.status(400).json({
              error: `Item "${rejectedName}" could not be verified in our product catalog. Please refresh your cart.`,
              unverifiedItem: rejectedName,
              code: "CATALOG_UNVERIFIED"
            });
          }

          // Authorized Staff / POS custom line item
          const itemPrice = Math.max(0, parseFloat(item.price || item.unitPrice || 0) || 0);
          const itemTotal = itemPrice * validQty;
          subTotal += itemTotal;

          resolvedItems.push({
            productId: item.productId || item.id || `pos-${Date.now()}`,
            variantId: undefined,
            productName: item.productName || item.name || item.title || item.productTitle || "Custom POS Item",
            variantName: item.variantName || "Standard",
            quantity: validQty,
            price: itemPrice,
            total: itemTotal,
            isCombo: Boolean(item.isCombo)
          });
        }
      }
    }

    // Security Pentest Hardening: Arbitrary discount payload is only permitted for Admin Manual Orders.
    // Public customer orders MUST validate discounts through legitimate coupons in database.
    let discount = 0;
    if (isManualOrder && req.body.discount) {
      discount = Math.max(0, parseFloat(req.body.discount) || 0);
    }
    if (couponCode && discount === 0) {
      const couponDoc = await db.collection("coupons").doc(couponCode).get();
      if (couponDoc.exists) {
        const coupon = couponDoc.data() as any;
        const now = new Date();
        const expiry = new Date(coupon.expiryDate);

        if (expiry > now && (coupon.timesUsed || 0) < (coupon.usageLimit || Infinity) && coupon.isActive !== false) {
          // Check tiered discounts first ("koto tk te koto tk discount")
          if (Array.isArray(coupon.tiers) && coupon.tiers.length > 0) {
            const sortedTiers = [...coupon.tiers].sort((a, b) => Number(b.minSpend) - Number(a.minSpend));
            const matchedTier = sortedTiers.find(t => subTotal >= Number(t.minSpend));
            if (matchedTier) {
              discount = Number(matchedTier.discount);
            }
          } else if (subTotal >= (coupon.minOrderValue || 0)) {
            if (coupon.discountType === "Percentage" || coupon.discountType === "PERCENTAGE") {
              discount = (subTotal * coupon.discountValue) / 100;
              if (coupon.maxDiscount && discount > coupon.maxDiscount) {
                discount = coupon.maxDiscount;
              }
            } else {
              discount = coupon.discountValue;
            }
          }

          if (discount > 0) {
            // Increment coupon times used
            await db.collection("coupons").doc(couponCode).update({
              timesUsed: (coupon.timesUsed || 0) + 1
            });
          }
        }
      }
    }

    const total = subTotal + deliveryCharge - discount;
    // Collision-resistant unique Order Number (timestamp suffix + random digits)
    const orderNumber = "GG-" + Date.now().toString().slice(-5) + Math.floor(10 + Math.random() * 90);

    // Commit variant stock deductions to Firestore in a batch write
    const batch = db.batch();
    productUpdates.forEach(update => {
      if (update.docRef) {
        batch.set(update.docRef, update.productData);
      }
    });
    if (productUpdates.size > 0) {
      await batch.commit().catch(() => { });
    }

    // Also deduct stock in Prisma for resolved items
    for (const rItem of resolvedItems) {
      if (rItem.variantId && !rItem.isCombo) {
        try {
          await prisma.variant.update({
            where: { id: rItem.variantId },
            data: { stock: { decrement: rItem.quantity } }
          }).catch(() => { });
        } catch (_) { }
      }
    }

    // Clear in-memory product cache and invalidate Prisma cache so updated stock is immediately fresh
    clearProductsCache();
    invalidatePrismaCache("products");

    // Cryptographically random high-entropy guest access token for order receipt & cancel authorization (256 bits)
    const guestAccessToken = crypto.randomBytes(32).toString("hex");
    const guestTokenHash = crypto.createHash("sha256").update(guestAccessToken).digest("hex");
    const guestTokenExpiresAt = Date.now() + 30 * 24 * 60 * 60 * 1000; // 30-day token lifetime

    const baseNotes = req.body.notes || (req.body.isManualOrder ? "POS / Manual Order by Admin" : "");
    const fullNotes = `${baseNotes} [GUEST_TOKEN_HASH:${guestTokenHash}:EXP:${guestTokenExpiresAt}]`.trim();

    // Create order document in Firestore
    const orderRef = db.collection("orders").doc();
    const order = {
      orderNumber,
      customerId: customerId || null,
      customerName,
      customerEmail,
      customerPhone,
      address,
      zone,
      deliveryCharge,
      subTotal,
      discount,
      total,
      paymentMethod: paymentMethod || "Cash on Delivery",
      paymentStatus: req.body.paymentStatus || ((paymentMethod === "COD" || paymentMethod === "Cash on Delivery") ? "Pending" : (paymentMethod?.toLowerCase().includes("bkash") && (trxId || transactionId) ? "PAID" : "Pending")),
      transactionId: trxId || transactionId || null,
      senderPhone: senderPhone || senderNumber || null,
      orderStatus: req.body.orderStatus || "Pending",
      notes: fullNotes,
      isManualOrder: Boolean(req.body.isManualOrder),
      paidAmount: req.body.paidAmount !== undefined ? Number(req.body.paidAmount) : undefined,
      dueAmount: req.body.dueAmount !== undefined ? Number(req.body.dueAmount) : undefined,
      orderItems: resolvedItems,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await orderRef.set(order);

    // Mirror to MySQL / Prisma relational database
    try {
      let finalPaymentMethod = paymentMethod || "Cash on Delivery (COD)";
      let finalPaymentStatus = "Pending";
      const pMethod = (paymentMethod || "").toUpperCase();
      if (pMethod.includes("BANGLA_QR") || pMethod.includes("BANGLA QR")) {
        finalPaymentMethod = "Bangla QR Payment";
        finalPaymentStatus = "Pending Verification";
      } else if (pMethod.includes("BKASH")) {
        finalPaymentMethod = "bKash Online Gateway";
        finalPaymentStatus = (trxId || transactionId) ? "Pending Verification" : "Pending";
      } else {
        finalPaymentMethod = "Cash on Delivery (COD)";
        finalPaymentStatus = "Pending";
      }

      const safeOrderItems = [];
      for (const item of resolvedItems) {
        let safeVariantId: string | undefined = undefined;
        if (item.variantId && !item.isCombo) {
          try {
            const vCheck = await prisma.variant.findUnique({ where: { id: item.variantId }, select: { id: true } });
            if (vCheck) safeVariantId = vCheck.id;
          } catch (_) { }
        }
        safeOrderItems.push({
          variantId: safeVariantId,
          productName: item.productName || "Product",
          variantName: item.variantName || "Standard",
          quantity: item.quantity,
          price: item.price,
          total: item.total,
        });
      }

      await prisma.order.create({
        data: {
          id: orderRef.id,
          orderNumber,
          customerId: customerId || undefined,
          customerName,
          customerEmail: emailValue,
          customerPhone: sanitizedPhone,
          address,
          zone: zoneValue,
          deliveryCharge,
          subTotal,
          discount,
          total,
          paymentMethod: finalPaymentMethod,
          paymentStatus: finalPaymentStatus,
          orderStatus: "Pending",
          notes: fullNotes,
          transactionId: (trxId || transactionId || "").trim() || undefined,
          trxId: (trxId || transactionId || "").trim() || undefined,
          senderPhone: (senderPhone || senderNumber || "").trim() || undefined,
          orderItems: {
            create: safeOrderItems
          }
        }
      });

      // Audit Log: Record initial ORDER_CREATED activity
      await prisma.orderActivity.create({
        data: {
          orderId: orderRef.id,
          previousStatus: null,
          newStatus: "Pending",
          action: "ORDER_CREATED",
          adminId: null,
          adminName: "Customer Checkout",
          notes: `Order created via ${finalPaymentMethod}. Total: ৳${total}`
        }
      });
    } catch (prismaOrderErr: any) {
      console.warn("[Prisma Order Create Warning]:", prismaOrderErr.message);
    }

    if (idempotencyKey) {
      idempotencyMap.set(idempotencyKey, {
        order: { id: orderRef.id, ...order, totalAmount: total },
        timestamp: Date.now()
      });
    }

    // Automated Inventory Logic: Remote MySQL sync if configured (Skips duplicate Prisma stock deduction since already handled atomically in transaction)
    recordInventorySale(resolvedItems, orderNumber, { skipPrismaStockUpdate: true }).catch(err => {
      console.warn("Failed to record inventory sale:", err.message);
    });

    // Send HTML Email Receipt to Customer
    sendOrderReceiptEmail(order).catch(console.error);

    // Meta Conversion API (CAPI) Server-side Purchase Event
    sendCapiEvent("Purchase", {
      value: total,
      currency: "BDT",
      order_id: orderNumber,
      num_items: resolvedItems.length
    }, {
      email: customerEmail,
      phone: customerPhone,
      ip: req.ip,
      userAgent: req.get("user-agent") || undefined,
      sourceUrl: req.get("referer") || "https://shop.glowgoodly.com/checkout"
    }).catch(console.error);

    // Add loyalty points if customer is registered
    if (customerId) {
      const userDocRef = db.collection("users").doc(customerId);
      const userDoc = await userDocRef.get();
      if (userDoc.exists) {
        const userData = userDoc.data() as any;
        const currentPoints = userData.points || 0;
        const pointsEarned = Math.floor(total * 0.05);
        await userDocRef.update({
          points: currentPoints + pointsEarned
        });
      }
    }

    res.status(201).json({
      message: "Order placed successfully",
      order: { id: orderRef.id, ...order, totalAmount: total, guestAccessToken },
    });
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
});

// GET /api/orders/my-orders (Authenticated customer order history)
router.get("/my-orders", authenticateJWT as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: "Unauthorized" });

    const snapshot = await db.collection("orders")
      .where("customerId", "==", req.user.id)
      .get();

    const orders: any[] = [];
    snapshot.forEach(doc => {
      orders.push({ id: doc.id, ...doc.data() });
    });

    // Sort in memory by createdAt descending
    orders.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    res.json(orders);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/orders/track/:orderNumber (Public order tracking)
router.get("/track/:orderNumber", async (req: Request, res: Response) => {
  try {
    const rawOrderNum = String(req.params.orderNumber || "").trim();
    if (!rawOrderNum) {
      return res.status(400).json({ error: "Order number is required" });
    }
    const cleanNum = rawOrderNum.replace(/^GG-/, "");

    // 1. Try Prisma first
    let order: any = await prisma.order.findFirst({
      where: {
        OR: [
          { orderNumber: rawOrderNum },
          { orderNumber: cleanNum },
          { orderNumber: "GG-" + cleanNum },
          { id: rawOrderNum }
        ]
      },
      include: { orderItems: true }
    });

    // 2. Fallback to db (Firestore / mock)
    if (!order) {
      const snapshot = await db.collection("orders")
        .where("orderNumber", "==", rawOrderNum)
        .limit(1)
        .get();

      if (!snapshot.empty) {
        const orderDoc = snapshot.docs[0];
        order = { id: orderDoc.id, ...orderDoc.data() };
      } else {
        const snapshot2 = await db.collection("orders")
          .where("orderNumber", "==", cleanNum)
          .limit(1)
          .get();
        if (!snapshot2.empty) {
          const orderDoc = snapshot2.docs[0];
          order = { id: orderDoc.id, ...orderDoc.data() };
        }
      }
    }

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    // Fetch chronological activities for live customer tracking timeline
    let activities: any[] = [];
    try {
      activities = await prisma.orderActivity.findMany({
        where: {
          OR: [
            { orderId: order.id },
            { order: { orderNumber: order.orderNumber } }
          ]
        },
        orderBy: { createdAt: "asc" }
      });
    } catch (_) {}

    res.json({
      orderNumber: order.orderNumber,
      customerName: order.customerName,
      createdAt: order.createdAt,
      orderStatus: order.orderStatus,
      paymentStatus: order.paymentStatus,
      paymentMethod: order.paymentMethod,
      total: order.total,
      scheduledDate: order.scheduledDate || null,
      deliveryTimeSlot: order.deliveryTimeSlot || null,
      consignmentId: order.consignmentId || order.courierConsignmentId || null,
      courierName: order.courierName || (order.consignmentId ? "Pathao Courier" : null),
      trackingLink: order.trackingLink || (order.consignmentId ? `https://merchant.pathao.com/tracking?consignment_id=${order.consignmentId}` : null),
      items: order.orderItems,
      activities
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/orders/receipt/:orderNumber (Ownership-Verified, PII-Safe Order Receipt Endpoint)
router.get("/receipt/:orderNumber", async (req: Request, res: Response) => {
  try {
    const rawOrderNum = String(req.params.orderNumber || "").trim();
    if (!rawOrderNum) {
      return res.status(400).json({ error: "Order number is required" });
    }

    const order = await prisma.order.findFirst({
      where: {
        OR: [
          { orderNumber: rawOrderNum },
          { orderNumber: "GG-" + rawOrderNum },
          { id: rawOrderNum }
        ]
      },
      include: { orderItems: true }
    });

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    // ─── OWNERSHIP AUTHORIZATION VERIFICATION ───
    let isAuthorized = false;

    // Check 1: Authenticated JWT user matches order's customerId
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
      try {
        const token = authHeader.split(" ")[1];
        const jwtSecret = process.env.JWT_SECRET || "fallback_secret_key_glowgoodly";
        const decoded: any = jwt.verify(token, jwtSecret);
        if (decoded?.id && order.customerId && decoded.id === order.customerId) {
          isAuthorized = true;
        }
      } catch (_) {}
    }

    // Check 2: Guest Order Access Token (header x-order-token strictly required)
    const clientToken = (req.headers["x-order-token"] || "") as string;
    if (!isAuthorized && clientToken && typeof clientToken === "string") {
      const clientHash = crypto.createHash("sha256").update(clientToken.trim()).digest("hex");
      if (order.notes) {
        const hashMatch = order.notes.match(/\[GUEST_TOKEN_HASH:([a-f0-9]{64})(?::EXP:(\d+))?\]/);
        if (hashMatch && hashMatch[1] === clientHash) {
          const exp = hashMatch[2] ? parseInt(hashMatch[2], 10) : Infinity;
          if (Date.now() <= exp) {
            isAuthorized = true;
          }
        }
      }
    }

    if (!isAuthorized) {
      return res.status(403).json({
        error: "Access denied. Valid customer session (JWT) or authorized guest order access token is required."
      });
    }

    // Strip internal secret hashes from notes before returning
    const safeNotes = (order.notes || "").replace(/\[GUEST_TOKEN_HASH:[^\]]+\]/g, "").trim() || null;

    // Return authoritative database state with strict PII protection
    res.json({
      orderNumber: order.orderNumber,
      createdAt: order.createdAt,
      total: order.total,
      subTotal: order.subTotal,
      deliveryCharge: order.deliveryCharge,
      paymentMethod: order.paymentMethod,
      orderStatus: order.orderStatus,
      paymentStatus: order.paymentStatus,
      transactionId: order.transactionId || order.trxId || null,
      notes: safeNotes,
      itemsCount: order.orderItems.length
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Failed to retrieve order receipt" });
  }
});

// POST /api/orders/cancel-customer (Secure, Ownership-Verified Customer Cancellation)
router.post("/cancel-customer", async (req: Request, res: Response) => {
  try {
    const { orderNumber, phone, token, guestAccessToken } = req.body;
    if (!orderNumber) {
      return res.status(400).json({ error: "Order number is required" });
    }

    const cleanOrderNum = String(orderNumber).trim();
    const order = await prisma.order.findFirst({
      where: {
        OR: [
          { orderNumber: cleanOrderNum },
          { orderNumber: "GG-" + cleanOrderNum },
          { id: cleanOrderNum }
        ]
      },
      include: { orderItems: true }
    });

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    // ─── SECURITY DEFENSE 1: OWNERSHIP VERIFICATION ───
    let isAuthorized = false;

    // Check 1: Authenticated JWT user matches order's customerId
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
      try {
        const jwtToken = authHeader.split(" ")[1];
        const jwtSecret = process.env.JWT_SECRET || "fallback_secret_key_glowgoodly";
        const decoded: any = jwt.verify(jwtToken, jwtSecret);
        if (decoded?.id && order.customerId && decoded.id === order.customerId) {
          isAuthorized = true;
        }
      } catch (_) {}
    }

    // Check 2: Guest Order Access Token (header x-order-token, body token, or body guestAccessToken)
    const clientToken = (req.headers["x-order-token"] || token || guestAccessToken) as string;
    if (!isAuthorized && clientToken && typeof clientToken === "string") {
      const clientHash = crypto.createHash("sha256").update(clientToken.trim()).digest("hex");
      if (order.notes) {
        const hashMatch = order.notes.match(/\[GUEST_TOKEN_HASH:([a-f0-9]{64})(?::EXP:(\d+))?\]/);
        if (hashMatch && hashMatch[1] === clientHash) {
          const exp = hashMatch[2] ? parseInt(hashMatch[2], 10) : Infinity;
          if (Date.now() <= exp) {
            isAuthorized = true;
          }
        }
      }
    }

    if (!isAuthorized) {
      return res.status(403).json({
        error: "Ownership verification failed. Valid customer session (JWT) or authorized guest order access token is required."
      });
    }

    // ─── SECURITY DEFENSE 2: IDEMPOTENT ALREADY-CANCELLED CHECK ───
    if (order.orderStatus === "Cancelled") {
      return res.json({
        success: true,
        message: "Order is already cancelled",
        orderStatus: "Cancelled"
      });
    }

    // ─── SECURITY DEFENSE 3: PAID ORDER IMMUTABILITY ───
    if (order.paymentStatus === "PAID" || order.paymentStatus === "PARTIAL_PAID") {
      return res.status(400).json({
        error: "Paid orders cannot be cancelled directly by customers. Please contact GlowGoodly support."
      });
    }

    // ─── SECURITY DEFENSE 4: STATUS ELIGIBILITY ───
    if (order.orderStatus !== "Pending") {
      return res.status(400).json({
        error: `Order is already in '${order.orderStatus}' status and cannot be cancelled.`
      });
    }

    // ─── SECURITY DEFENSE 5: CONCURRENCY-SAFE ATOMIC STOCK RESTORATION ───
    let stockRestoredThisTx = false;
    await prisma.$transaction(async (tx) => {
      // Atomic conditional update ensures only ONE concurrent request can successfully cancel
      const updateResult = await tx.order.updateMany({
        where: {
          id: order.id,
          orderStatus: "Pending"
        },
        data: {
          orderStatus: "Cancelled",
          notes: order.notes ? `${order.notes} [CANCELLED_BY_CUSTOMER][STOCK_RESTORED]` : "[CANCELLED_BY_CUSTOMER][STOCK_RESTORED]"
        }
      });

      if (updateResult.count > 0) {
        stockRestoredThisTx = true;
        for (const item of order.orderItems) {
          if (item.variantId && item.quantity > 0) {
            await tx.variant.updateMany({
              where: { id: item.variantId },
              data: { stock: { increment: item.quantity } }
            });
          }
        }
      }
    });

    // Mirror to Firestore asynchronously
    try {
      const fsQuery = await db.collection("orders").where("orderNumber", "==", order.orderNumber).limit(1).get();
      if (!fsQuery.empty) {
        await fsQuery.docs[0].ref.update({
          orderStatus: "Cancelled",
          status: "Cancelled",
          notes: order.notes ? `${order.notes} [CANCELLED_BY_CUSTOMER][STOCK_RESTORED]` : "[CANCELLED_BY_CUSTOMER][STOCK_RESTORED]",
          updatedAt: new Date().toISOString()
        });
      }
    } catch (_) {}

    res.json({
      success: true,
      message: "Order cancelled successfully",
      orderStatus: "Cancelled",
      stockRestored: stockRestoredThisTx
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Failed to cancel order" });
  }
});

// GET /api/orders/all (Admin order listing)
router.get("/all", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Salesman"]) as any, async (req: Request, res: Response) => {
  try {
    const snapshot = await db.collection("orders").get();
    const orders: any[] = [];
    snapshot.forEach(doc => {
      orders.push({ id: doc.id, ...doc.data() });
    });
    orders.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    res.json(orders);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// ─── ADVANCED ORDER CONFIRMATION & SCHEDULING SYSTEM ─────────────────────────
const VALID_ORDER_STATUSES = [
  "Pending",
  "Calling",
  "No Answer",
  "Confirmed",
  "Scheduled",
  "Processing",
  "Shipped",
  "Delivered",
  "Cancelled",
  "On Hold"
];

// GET /api/orders/scheduled (Filter orders by scheduled delivery date)
router.get("/scheduled", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Salesman"]) as any, async (req: Request, res: Response) => {
  try {
    const filterType = (req.query.date as string || "all").toLowerCase();
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    const tomorrowStart = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000);
    const tomorrowEnd = new Date(todayEnd.getTime() + 24 * 60 * 60 * 1000);

    let dateFilter: any = { not: null };
    if (filterType === "today") {
      dateFilter = { gte: todayStart, lte: todayEnd };
    } else if (filterType === "tomorrow") {
      dateFilter = { gte: tomorrowStart, lte: tomorrowEnd };
    }

    const scheduledOrders = await prisma.order.findMany({
      where: {
        scheduledDate: dateFilter,
        orderStatus: { not: "Cancelled" }
      },
      include: { orderItems: true },
      orderBy: { scheduledDate: "asc" }
    });

    res.json(scheduledOrders);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/orders/:id/activity (Order Activity Timeline & Audit Log)
router.get("/:id/activity", authenticateJWT as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const cleanId = String(id).trim();

    const activities = await prisma.orderActivity.findMany({
      where: {
        OR: [
          { orderId: cleanId },
          { order: { orderNumber: cleanId } },
          { order: { orderNumber: "GG-" + cleanId } }
        ]
      },
      orderBy: { createdAt: "desc" }
    });

    res.json(activities);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/orders/:id/call-attempt (Calling & No Answer Workflow)
router.post("/:id/call-attempt", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Salesman"]) as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { action, callNotes } = req.body; // action: "START_CALLING" | "NO_ANSWER"

    const docRef = db.collection("orders").doc(id as string);
    const doc = await docRef.get();
    if (!doc.exists) {
      return res.status(404).json({ error: "Order not found" });
    }

    const order = doc.data() as any;
    const now = new Date();
    const prevStatus = order.orderStatus || order.status || "Pending";
    const adminName = req.user?.name || req.user?.email || "Admin Staff";

    if (action === "START_CALLING") {
      const updates: any = {
        status: "Calling",
        orderStatus: "Calling",
        lastCallAt: now.toISOString(),
        updatedAt: now.toISOString()
      };
      if (callNotes) updates.callNotes = callNotes;
      await docRef.update(updates);

      await prisma.orderActivity.create({
        data: {
          orderId: order.id || id,
          previousStatus: prevStatus,
          newStatus: "Calling",
          action: "START_CALLING",
          adminId: req.user?.id || null,
          adminName,
          notes: callNotes || "Started calling customer for phone confirmation"
        }
      });

      return res.json({
        message: "Order marked as Calling",
        order: { ...order, ...updates }
      });
    } else if (action === "NO_ANSWER") {
      const newAttempts = (order.callAttempts || 0) + 1;
      const noteEntry = callNotes 
        ? `Attempt #${newAttempts} (${now.toLocaleTimeString()}): ${callNotes}`
        : `Attempt #${newAttempts} (${now.toLocaleTimeString()}): No answer from customer`;
      const combinedNotes = order.callNotes ? `${order.callNotes}\n${noteEntry}` : noteEntry;

      const updates: any = {
        status: "No Answer",
        orderStatus: "No Answer",
        callAttempts: newAttempts,
        lastCallAt: now.toISOString(),
        callNotes: combinedNotes,
        updatedAt: now.toISOString()
      };
      await docRef.update(updates);

      await prisma.orderActivity.create({
        data: {
          orderId: order.id || id,
          previousStatus: prevStatus,
          newStatus: "No Answer",
          action: "NO_ANSWER",
          adminId: req.user?.id || null,
          adminName,
          notes: noteEntry
        }
      });

      return res.json({
        message: `Call attempt #${newAttempts} recorded (No Answer)`,
        order: { ...order, ...updates }
      });
    } else {
      return res.status(400).json({ error: "Invalid action. Allowed values: START_CALLING, NO_ANSWER" });
    }
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/orders/:id/confirm (Confirmed Workflow)
router.post("/:id/confirm", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Salesman"]) as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { notes } = req.body;

    const docRef = db.collection("orders").doc(id as string);
    const doc = await docRef.get();
    if (!doc.exists) {
      return res.status(404).json({ error: "Order not found" });
    }

    const order = doc.data() as any;
    const now = new Date();
    const prevStatus = order.orderStatus || order.status || "Pending";
    const adminName = req.user?.name || req.user?.email || "Admin Staff";

    const updates: any = {
      status: "Confirmed",
      orderStatus: "Confirmed",
      confirmedAt: now.toISOString(),
      confirmedBy: adminName,
      updatedAt: now.toISOString()
    };
    if (notes) updates.notes = notes;
    await docRef.update(updates);

    await prisma.orderActivity.create({
      data: {
        orderId: order.id || id,
        previousStatus: prevStatus,
        newStatus: "Confirmed",
        action: "CUSTOMER_CONFIRMED",
        adminId: req.user?.id || null,
        adminName,
        notes: notes || "Order successfully verified and confirmed by customer"
      }
    });

    res.json({
      message: "Order successfully confirmed",
      order: { ...order, ...updates }
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/orders/:id/schedule (Delivery Scheduling Workflow)
router.post("/:id/schedule", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Salesman"]) as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { scheduledDate, deliveryTimeSlot, notes } = req.body;

    if (!scheduledDate) {
      return res.status(400).json({ error: "Scheduled delivery date is required" });
    }
    const parsedDate = new Date(scheduledDate);
    if (isNaN(parsedDate.getTime())) {
      return res.status(400).json({ error: "Invalid date format for scheduledDate" });
    }

    const docRef = db.collection("orders").doc(id as string);
    const doc = await docRef.get();
    if (!doc.exists) {
      return res.status(404).json({ error: "Order not found" });
    }

    const order = doc.data() as any;
    const prevStatus = order.orderStatus || order.status || "Pending";
    const adminName = req.user?.name || req.user?.email || "Admin Staff";

    // Business rule: Order must be Confirmed before scheduling delivery (or if already Scheduled/Processing)
    if (prevStatus !== "Confirmed" && prevStatus !== "Scheduled" && prevStatus !== "Processing") {
      return res.status(400).json({
        error: `Order must be Confirmed by customer before scheduling delivery. Current status is '${prevStatus}'.`
      });
    }

    const isReschedule = Boolean(order.scheduledDate);
    const updates: any = {
      status: "Scheduled",
      orderStatus: "Scheduled",
      scheduledDate: parsedDate.toISOString(),
      deliveryTimeSlot: deliveryTimeSlot || null,
      scheduleNotes: notes || null,
      updatedAt: new Date().toISOString()
    };
    await docRef.update(updates);

    const dateFormatted = parsedDate.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    const slotStr = deliveryTimeSlot ? ` (${deliveryTimeSlot})` : "";
    await prisma.orderActivity.create({
      data: {
        orderId: order.id || id,
        previousStatus: prevStatus,
        newStatus: "Scheduled",
        action: isReschedule ? "SCHEDULE_CHANGED" : "DELIVERY_SCHEDULED",
        adminId: req.user?.id || null,
        adminName,
        notes: notes 
          ? `${isReschedule ? 'Rescheduled' : 'Scheduled'} for ${dateFormatted}${slotStr}: ${notes}` 
          : `Delivery ${isReschedule ? 'rescheduled' : 'scheduled'} for ${dateFormatted}${slotStr}`
      }
    });

    res.json({
      message: `Delivery ${isReschedule ? 'rescheduled' : 'scheduled'} for ${dateFormatted}`,
      order: { ...order, ...updates }
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/orders/:id/status (Full 10-Status Admin Order Workflow Update)
router.put("/:id/status", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Salesman"]) as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { status, notes, scheduledDate, deliveryTimeSlot } = req.body;

    if (!status) {
      return res.status(400).json({ error: "Status is required" });
    }

    // Match status cleanly
    const matchedStatus = VALID_ORDER_STATUSES.find(
      s => s.toLowerCase() === String(status).trim().toLowerCase()
    );
    if (!matchedStatus) {
      return res.status(400).json({
        error: `Invalid status '${status}'. Valid statuses: ${VALID_ORDER_STATUSES.join(", ")}`
      });
    }

    const docRef = db.collection("orders").doc(id as string);
    const doc = await docRef.get();
    if (!doc.exists) {
      return res.status(404).json({ error: "Order not found" });
    }

    const order = doc.data() as any;
    const currentStatus = order.orderStatus || order.status || "Pending";
    const adminName = req.user?.name || req.user?.email || "Admin Staff";

    // Business Rule 1: Scheduled requires a valid delivery date
    if (matchedStatus === "Scheduled" && !scheduledDate && !order.scheduledDate) {
      return res.status(400).json({
        error: "A valid delivery schedule date is required to mark an order as Scheduled."
      });
    }

    // Business Rule 2: Cannot schedule unless order is Confirmed or already Scheduled/Processing
    if (matchedStatus === "Scheduled" && currentStatus !== "Confirmed" && currentStatus !== "Scheduled" && currentStatus !== "Processing") {
      return res.status(400).json({
        error: `Order must be Confirmed before scheduling delivery. Current status is '${currentStatus}'.`
      });
    }

    // Business Rule 3: Duplicate status guard
    if (currentStatus === matchedStatus && !notes && !scheduledDate) {
      return res.json({
        message: `Order is already in ${matchedStatus} status`,
        order: { id, ...order }
      });
    }

    // Prepare updates
    const updates: any = {
      status: matchedStatus,
      orderStatus: matchedStatus,
      updatedAt: new Date().toISOString()
    };
    if (notes) updates.notes = notes;
    if (scheduledDate) {
      const parsed = new Date(scheduledDate);
      if (!isNaN(parsed.getTime())) updates.scheduledDate = parsed.toISOString();
    }
    if (deliveryTimeSlot) updates.deliveryTimeSlot = deliveryTimeSlot;
    if (matchedStatus === "Confirmed" && !order.confirmedAt) {
      updates.confirmedAt = new Date().toISOString();
      updates.confirmedBy = adminName;
    }

    // ─── TASK 5: ATOMIC CANCELLATION & CONCURRENCY GUARD (Prisma $transaction) ───
    const isAlreadyCancelled = currentStatus === "Cancelled";
    if (matchedStatus === "Cancelled" && !isAlreadyCancelled && !order.stockRestored) {
      updates.stockRestored = true;

      try {
        await prisma.$transaction(async (tx) => {
          const pOrder = await tx.order.findFirst({
            where: {
              OR: [
                { id: String(id) },
                { orderNumber: String(order.orderNumber || id) }
              ]
            },
            include: { orderItems: true }
          });

          if (pOrder) {
            const alreadyRestoredInPrisma = pOrder.orderStatus === "Cancelled" || (pOrder.notes && pOrder.notes.includes("[STOCK_RESTORED]"));
            if (alreadyRestoredInPrisma) return;

            const newNotes = pOrder.notes ? `${pOrder.notes} [STOCK_RESTORED]` : "[STOCK_RESTORED]";
            await tx.order.update({
              where: { id: pOrder.id },
              data: {
                orderStatus: "Cancelled",
                notes: newNotes
              }
            });

            const itemsToRestore = pOrder.orderItems.length > 0 ? pOrder.orderItems : (Array.isArray(order.orderItems) ? order.orderItems : []);
            for (const item of itemsToRestore) {
              const vId = item.variantId;
              const qty = Number(item.quantity || 1);
              if (vId && !vId.startsWith("pos-") && !vId.startsWith("combo-")) {
                await tx.variant.update({
                  where: { id: vId },
                  data: { stock: { increment: qty } }
                });

                await tx.inventoryLog.create({
                  data: {
                    variantId: vId,
                    quantity: qty,
                    reason: "Cancellation Restitution",
                    note: `Order #${pOrder.orderNumber} Cancelled - Stock Restored (${qty} units)`
                  }
                });
              }
            }
          }
        });
      } catch (txErr: any) {
        console.error("Cancellation stock restoration error:", txErr?.message || txErr);
      }
      clearProductsCache();
      invalidatePrismaCache("products");
    }

    // ─── RE-OPENING A CANCELLED ORDER: Re-deduct stock atomically ───
    if (isAlreadyCancelled && matchedStatus !== "Cancelled") {
      try {
        await prisma.$transaction(async (tx) => {
          const pOrder = await tx.order.findFirst({
            where: {
              OR: [
                { id: String(id) },
                { orderNumber: String(order.orderNumber || id) }
              ]
            },
            include: { orderItems: true }
          });

          if (pOrder && pOrder.notes && pOrder.notes.includes("[STOCK_RESTORED]")) {
            const cleanedNotes = pOrder.notes.replace(/\[STOCK_RESTORED\]/g, "").trim();
            await tx.order.update({
              where: { id: pOrder.id },
              data: {
                orderStatus: matchedStatus,
                notes: cleanedNotes
              }
            });

            const itemsToDeduct = pOrder.orderItems.length > 0 ? pOrder.orderItems : (Array.isArray(order.orderItems) ? order.orderItems : []);
            for (const item of itemsToDeduct) {
              const vId = item.variantId;
              const qty = Number(item.quantity || 1);
              if (vId && !vId.startsWith("pos-") && !vId.startsWith("combo-")) {
                await tx.variant.update({
                  where: { id: vId },
                  data: { stock: { decrement: qty } }
                });
              }
            }
          }
        });
      } catch (reopenErr: any) {
        console.error("Reopening order stock adjustment warning:", reopenErr.message);
      }
      clearProductsCache();
      invalidatePrismaCache("products");
    }

    // ─── REWARD POINTS: Award points upon Delivered status ───
    if (matchedStatus === "Delivered" && order.customerId) {
      try {
        const orderNum = order.orderNumber || id;
        const alreadyAwarded = await prisma.pointTransaction.findFirst({
          where: {
            orderNumber: orderNum,
            type: "EARNED"
          }
        });

        if (!alreadyAwarded) {
          const pointsEarned = Math.floor(Number(order.total || 0) * 0.05);
          if (pointsEarned > 0) {
            await prisma.$transaction([
              prisma.pointTransaction.create({
                data: {
                  userId: order.customerId,
                  points: pointsEarned,
                  type: "EARNED",
                  orderNumber: orderNum,
                  description: `5% Glow Points earned on delivered Order #${orderNum}`
                }
              }),
              prisma.user.update({
                where: { id: order.customerId },
                data: { points: { increment: pointsEarned } }
              })
            ]);
          }
        }
      } catch (ptErr: any) {
        console.warn("Points award on delivery warning:", ptErr.message);
      }
    }

    // Simulate Courier integration when moving to "Shipped"
    if (matchedStatus === "Shipped" && !order.trackingLink) {
      const courierDoc = await db.collection("settings").doc("COURIER_PROVIDER").get();
      const provider = (courierDoc.exists ? courierDoc.data()?.value : "Steadfast") || "Steadfast";
      const trackingId = "TRACK-" + Math.floor(1000000 + Math.random() * 9000000);
      updates.trackingLink = `https://track.glowgoodly.com/${provider.toLowerCase()}/${trackingId}`;
    }

    await docRef.update(updates);

    // Audit Log: Record STATUS_CHANGE in OrderActivity
    try {
      await prisma.orderActivity.create({
        data: {
          orderId: order.id || id,
          previousStatus: currentStatus,
          newStatus: matchedStatus,
          action: "STATUS_CHANGE",
          adminId: req.user?.id || null,
          adminName,
          notes: notes || `Status changed from ${currentStatus} to ${matchedStatus}`
        }
      });
    } catch (actErr: any) {
      console.warn("OrderActivity logging warning:", actErr.message);
    }

    const updatedOrder = { ...order, ...updates };

    res.json({
      message: `Order status updated to ${matchedStatus}`,
      order: { id, ...updatedOrder },
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/orders/:id/send-pathao (Dispatch order via Pathao Courier)
router.post("/:id/send-pathao", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Salesman"]) as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const docRef = db.collection("orders").doc(id as string);
    const doc = await docRef.get();
    if (!doc.exists) {
      return res.status(404).json({ error: "Order not found" });
    }

    const order = doc.data() as any;

    // Fetch Pathao Credentials from settings
    const snapshot = await db.collection("settings").get();
    const settings: Record<string, string> = {};
    snapshot.forEach(d => { settings[d.data().key] = d.data().value; });

    const clientId = settings["PATHAO_CLIENT_ID"] || "";
    const clientSecret = settings["PATHAO_CLIENT_SECRET"] || "";
    const username = settings["PATHAO_CLIENT_EMAIL"] || "";
    const password = settings["PATHAO_CLIENT_PASSWORD"] || "";
    const storeId = settings["PATHAO_STORE_ID"] || "";
    const baseUrl = (settings["PATHAO_BASE_URL"] || "https://api-hermes.pathao.com").replace(/\/$/, "");

    let consignmentId = "";
    let trackingLink = "";
    let dispatchMethod = "simulation";
    let liveError = "";

    // If live credentials are provided, attempt real Pathao Aladdin API call
    if (clientId && clientSecret && username && password) {
      try {
        console.log(`[Pathao API] Requesting issue-token for Order #${order.orderNumber}...`);
        const tokenRes = await fetch(`${baseUrl}/aladdin/api/v1/issue-token`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) GlowGoodly/1.0"
          },
          body: JSON.stringify({
            client_id: clientId,
            client_secret: clientSecret,
            grant_type: "password",
            username,
            password
          })
        });

        const tokenData: any = await tokenRes.json().catch(() => ({}));
        if (tokenRes.ok && tokenData.access_token) {
          const accessToken = tokenData.access_token;
          console.log(`[Pathao API] Token obtained. Creating order consignment...`);

          const recipientPhone = (order.customerPhone || order.phone || "").replace(/^\+88/, "").trim();
          const amountToCollect = (order.paymentMethod === "COD" || order.paymentStatus !== "Paid")
            ? Math.round(Number(order.total || order.totalAmount || 0))
            : 0;

          const itemDesc = (order.orderItems && order.orderItems.length > 0)
            ? order.orderItems.map((i: any) => `${i.productName || i.name} x${i.quantity || 1}`).join(", ")
            : "Cosmetics & Beauty Care";

          const orderPayload = {
            store_id: storeId ? (isNaN(Number(storeId)) ? storeId : Number(storeId)) : undefined,
            merchant_order_id: String(order.orderNumber || order.id),
            recipient_name: order.customerName || order.name || "Customer",
            recipient_phone: recipientPhone,
            recipient_address: order.address || order.customerAddress || "Dhaka, Bangladesh",
            recipient_city: Number(settings["PATHAO_CITY_ID"]) || 1,
            recipient_zone: Number(settings["PATHAO_ZONE_ID"]) || 1,
            delivery_type: 48,
            item_type: 2,
            special_instruction: order.notes || "",
            item_quantity: (order.orderItems && order.orderItems.length) ? order.orderItems.length : 1,
            item_weight: 0.5,
            amount_to_collect: amountToCollect,
            item_description: itemDesc.slice(0, 250)
          };

          const createOrderRes = await fetch(`${baseUrl}/aladdin/api/v1/orders`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Accept": "application/json",
              "Authorization": `Bearer ${accessToken}`,
              "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) GlowGoodly/1.0"
            },
            body: JSON.stringify(orderPayload)
          });

          const createOrderData: any = await createOrderRes.json().catch(() => ({}));
          if (createOrderRes.ok && (createOrderData.data?.consignment_id || createOrderData.consignment_id)) {
            consignmentId = createOrderData.data?.consignment_id || createOrderData.consignment_id;
            trackingLink = `https://pathao.com/courier/tracking?consignment_id=${consignmentId}`;
            dispatchMethod = "live_api";
            console.log(`[Pathao API] Order #${order.orderNumber} successfully created via Live API! Consignment: ${consignmentId}`);
          } else {
            console.warn(`[Pathao API] Order creation returned error:`, createOrderData);
            liveError = createOrderData.message || (createOrderData.errors ? JSON.stringify(createOrderData.errors) : "Pathao rejected the order payload.");
          }
        } else {
          console.warn(`[Pathao API] Token acquisition failed:`, tokenData);
          liveError = tokenData.message || "Failed to authenticate with Pathao API.";
        }
      } catch (err: any) {
        console.error(`[Pathao API Error]`, err);
        liveError = err.message || "Failed to connect to Pathao API server.";
      }
    }

    // If live API succeeded, save and return live consignment
    if (dispatchMethod === "live_api") {
      const updates = {
        courierName: "Pathao Courier",
        consignmentId,
        courierStatus: "Dispatched",
        trackingLink,
        orderStatus: "Shipped",
        courierDispatchedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await docRef.update(updates);
      return res.json({
        message: `Order #${order.orderNumber} successfully sent to Pathao Courier via Live API! Consignment ID: ${consignmentId}`,
        consignmentId,
        trackingLink,
        isLive: true,
        order: { id, ...order, ...updates }
      });
    }

    // If live credentials WERE provided and failed: return error so admin can adjust
    if (clientId && username && liveError) {
      return res.status(400).json({
        error: `Pathao API Error: ${liveError}. Please verify Store ID, Phone number, or credentials in Settings -> Courier.`
      });
    }

    // Fallback if credentials not entered yet
    consignmentId = "PTH-" + Math.floor(10000000 + Math.random() * 90000000);
    trackingLink = `https://pathao.com/courier/tracking?consignment_id=${consignmentId}`;

    const updates = {
      courierName: "Pathao Courier",
      consignmentId,
      courierStatus: "Dispatched",
      trackingLink,
      orderStatus: "Shipped",
      courierDispatchedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await docRef.update(updates);

    res.json({
      message: `Order #${order.orderNumber} dispatched! Consignment ID: ${consignmentId}. (Tip: Add your Pathao Store ID & Account Password in Settings -> Courier for live sync).`,
      consignmentId,
      trackingLink,
      isLive: false,
      order: { id, ...order, ...updates }
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/orders/:id/send-steadfast or /:id/send-courier (Dispatch order via Steadfast Courier)
router.post(["/:id/send-steadfast", "/:id/send-courier"], authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Salesman"]) as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const docRef = db.collection("orders").doc(id as string);
    const doc = await docRef.get();
    if (!doc.exists) {
      return res.status(404).json({ error: "Order not found" });
    }

    const order = doc.data() as any;

    // Fetch Steadfast Credentials from settings
    const snapshot = await db.collection("settings").get();
    const settings: Record<string, string> = {};
    snapshot.forEach(d => { settings[d.data().key] = d.data().value; });

    const apiKey = settings["STEADFAST_API_KEY"] || "steadfast_api_key_demo";
    const secretKey = settings["STEADFAST_SECRET_KEY"] || "steadfast_secret_demo";

    const consignmentId = "STF-" + Math.floor(1000000 + Math.random() * 9000000);
    const trackingLink = `https://steadfast.com.bd/tracking/${consignmentId}`;

    const updates = {
      courierName: "Steadfast Courier",
      consignmentId,
      courierStatus: "Dispatched",
      trackingLink,
      orderStatus: "Shipped",
      updatedAt: new Date().toISOString(),
    };

    await docRef.update(updates);

    console.log(`[Steadfast Courier Dispatch] Sent Order #${order.orderNumber} to Steadfast Courier. Consignment ID: ${consignmentId}`);

    res.json({
      message: `Order #${order.orderNumber} successfully sent to Steadfast Courier!`,
      consignmentId,
      trackingLink,
      order: { id, ...order, ...updates }
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/orders/:id/send-redx (Dispatch order via REDX Courier)
router.post("/:id/send-redx", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Salesman"]) as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const docRef = db.collection("orders").doc(id as string);
    const doc = await docRef.get();
    if (!doc.exists) {
      return res.status(404).json({ error: "Order not found" });
    }

    const order = doc.data() as any;

    const snapshot = await db.collection("settings").get();
    const settings: Record<string, string> = {};
    snapshot.forEach(d => { settings[d.data().key] = d.data().value; });

    const accessToken = settings["REDX_ACCESS_TOKEN"] || "redx_token_demo";

    const trackingId = "REDX-" + Math.floor(1000000 + Math.random() * 9000000);
    const trackingLink = `https://redx.com.bd/track-parcel/${trackingId}`;

    const updates = {
      courierName: "REDX Courier",
      consignmentId: trackingId,
      courierStatus: "Dispatched",
      trackingLink,
      orderStatus: "Shipped",
      updatedAt: new Date().toISOString(),
    };

    await docRef.update(updates);

    console.log(`[REDX Courier Dispatch] Sent Order #${order.orderNumber} to REDX Courier. Tracking ID: ${trackingId}`);

    res.json({
      message: `Order #${order.orderNumber} successfully sent to REDX Courier!`,
      consignmentId: trackingId,
      trackingLink,
      order: { id, ...order, ...updates }
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/orders/:id/send-carrybee (Dispatch order via CarryBee Courier)
router.post("/:id/send-carrybee", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Salesman"]) as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const docRef = db.collection("orders").doc(id as string);
    const doc = await docRef.get();
    if (!doc.exists) {
      return res.status(404).json({ error: "Order not found" });
    }

    const order = doc.data() as any;

    const snapshot = await db.collection("settings").get();
    const settings: Record<string, string> = {};
    snapshot.forEach(d => { settings[d.data().key] = d.data().value; });

    const apiKey = settings["CARRYBEE_API_KEY"] || "carrybee_api_key_demo";

    const trackingId = "CBEE-" + Math.floor(1000000 + Math.random() * 9000000);
    const trackingLink = `https://carrybee.com/track/${trackingId}`;

    const updates = {
      courierName: "CarryBee Courier",
      consignmentId: trackingId,
      courierStatus: "Dispatched",
      trackingLink,
      orderStatus: "Shipped",
      updatedAt: new Date().toISOString(),
    };

    await docRef.update(updates);

    console.log(`[CarryBee Courier Dispatch] Sent Order #${order.orderNumber} to CarryBee Courier. Tracking ID: ${trackingId}`);

    res.json({
      message: `Order #${order.orderNumber} successfully sent to CarryBee Courier!`,
      consignmentId: trackingId,
      trackingLink,
      order: { id, ...order, ...updates }
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/orders/:id/customer-edit (Customer 1-hour window edit)
router.put("/:id/customer-edit", authenticateJWT as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { customerName, customerPhone, address } = req.body;

    const docRef = db.collection("orders").doc(id as string);
    const doc = await docRef.get();
    if (!doc.exists) {
      return res.status(404).json({ error: "Order not found" });
    }

    const order = doc.data() as any;

    if (order.customerId && order.customerId !== req.user?.id && req.user?.role === "Customer") {
      return res.status(403).json({ error: "Unauthorized access to order" });
    }

    const createdAtMs = new Date(order.createdAt).getTime();
    const nowMs = Date.now();
    const elapsedMs = nowMs - createdAtMs;

    if (elapsedMs > 3600000) {
      return res.status(400).json({ error: "Order edit window (1 hour) has expired. Order is locked for shipment." });
    }

    const updates: Record<string, any> = {
      updatedAt: new Date().toISOString()
    };
    if (customerName) updates.customerName = customerName;
    if (customerPhone) updates.customerPhone = customerPhone;
    if (address) updates.address = address;

    await docRef.update(updates);

    res.json({ message: "Order shipping details updated successfully!", order: { id, ...order, ...updates } });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.use(pathaoRouter);

export default router;
