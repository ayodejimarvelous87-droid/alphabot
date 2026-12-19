const express = require("express");

const router = express.Router();


const auth = require("../middleware/auth");
const { purchaseLimiter } = require("../middleware/rateLimiter");


const {
    buyAirtime,
    verifyAirtime
} = require("../controllers/airtimeController");



// Buy airtime

router.post(
    "/buy",
    auth,
    purchaseLimiter,
    buyAirtime
);




// Verify an existing airtime transaction.
router.post(
    "/verify/:reference",
    auth,
    purchaseLimiter,
    verifyAirtime
);

module.exports = router;
