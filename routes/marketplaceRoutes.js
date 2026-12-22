const express = require("express");
const router = express.Router();

const {
  getJumiaProducts,
  getJumiaProduct
} = require("../controllers/jumiaController");

router.get("/", getJumiaProducts);
router.get("/product/:id", getJumiaProduct);

module.exports = router;
