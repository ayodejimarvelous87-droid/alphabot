const express = require("express");
const auth = require("../middleware/auth");
const {
  getWishlist,
  addToWishlist,
  removeFromWishlist,
} = require("../controllers/marketplaceWishlistController");
const router = express.Router();
const {
  getFollowStatus,
  followStore,
  unfollowStore,
} = require("../controllers/marketplaceFollowController");


const {
  getJumiaProducts,
  getJumiaProduct
} = require("../controllers/jumiaController");


router.get("/follows/ab-marketplace", (req, res, next) => {
  req.params.storeId = "ab-marketplace";
  next();
}, getFollowStatus);

router.post("/follows/ab-marketplace", auth, (req, res, next) => {
  req.params.storeId = "ab-marketplace";
  next();
}, followStore);

router.delete("/follows/ab-marketplace", auth, (req, res, next) => {
  req.params.storeId = "ab-marketplace";
  next();
}, unfollowStore);

router.get("/follows/seller/:sellerId", (req, res, next) => {
  req.params.storeId = req.params.sellerId;
  next();
}, getFollowStatus);

router.post("/follows/seller/:sellerId", auth, (req, res, next) => {
  req.params.storeId = req.params.sellerId;
  next();
}, followStore);

router.delete("/follows/seller/:sellerId", auth, (req, res, next) => {
  req.params.storeId = req.params.sellerId;
  next();
}, unfollowStore);

router.get("/wishlist", auth, getWishlist);
router.post("/wishlist/:productId", auth, addToWishlist);
router.delete("/wishlist/:productId", auth, removeFromWishlist);

router.get("/", getJumiaProducts);
router.get("/product/:id", getJumiaProduct);

module.exports = router;
