import { Router } from "express";
import {
  getAllSections,
  getSectionByKey,
  createSectionItem,
  updateSectionItem,
  deleteSectionItem,
  bulkDeleteSectionItems,
  reorderSectionItems,
} from "../controllers/sectionController";
import { uploadSectionImage } from "../config/multer";
import { authenticateJWT, requirePermission } from "../middleware/auth";

const router = Router();

// Public routes for Storefront & Homepage
router.get("/sections", getAllSections);
router.get("/sections/:sectionKey", getSectionByKey);

// Admin routes (supports /api/admin/sections and /api/sections)
const requireBannerPerm = requirePermission("banners.manage");

// Create
router.post(
  "/admin/sections",
  authenticateJWT,
  requireBannerPerm,
  uploadSectionImage.single("image"),
  createSectionItem
);
router.post(
  "/sections",
  authenticateJWT,
  requireBannerPerm,
  uploadSectionImage.single("image"),
  createSectionItem
);

// Update
router.put(
  "/admin/sections/:id",
  authenticateJWT,
  requireBannerPerm,
  uploadSectionImage.single("image"),
  updateSectionItem
);
router.put(
  "/sections/:id",
  authenticateJWT,
  requireBannerPerm,
  uploadSectionImage.single("image"),
  updateSectionItem
);

// Delete
router.delete(
  "/admin/sections/:id",
  authenticateJWT,
  requireBannerPerm,
  deleteSectionItem
);
router.delete(
  "/sections/:id",
  authenticateJWT,
  requireBannerPerm,
  deleteSectionItem
);

// Bulk Delete
router.post(
  "/admin/sections/bulk-delete",
  authenticateJWT,
  requireBannerPerm,
  bulkDeleteSectionItems
);
router.post(
  "/sections/bulk-delete",
  authenticateJWT,
  requireBannerPerm,
  bulkDeleteSectionItems
);

// Reorder
router.post(
  "/admin/sections/reorder",
  authenticateJWT,
  requireBannerPerm,
  reorderSectionItems
);
router.post(
  "/sections/reorder",
  authenticateJWT,
  requireBannerPerm,
  reorderSectionItems
);

export default router;
