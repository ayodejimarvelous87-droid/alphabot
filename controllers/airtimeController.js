const mongoose = require("mongoose");
const AppError = require("../utils/AppError");
const AirtimeOverride = require("../models/AirtimeOverride");
const Airtime = require("../models/Airtime");
const Profit = require("../models/Profit");
const Wallet = require("../models/wallet");
const Transaction = require("../models/Transaction");
const { createNotification } = require("../services/notificationService");
const normalizePhone = require("../utils/phone");
const getErrorMessage = require("../utils/errorHandler");
const {
  purchaseAirtime,
  verifyAirtime: verifyGsubzAirtime
} = require("../services/gsubzService");
const { finalizeAirtime } = require("../services/airtimeFinalizationService");
const { checkIdempotency } = require("../utils/idempotency");
const { checkFraudLimits } = require("../services/fraudDetectionService");
const sendEmail = require("../services/emailService");
const { awardPurchaseCoins } = require("../services/abCoinService");


// Buy airtime

const buyAirtime = async(req,res)=>{

try{

const {
  network,
  amount,
  phone
} = req.body;


const idempotencyKey =
req.headers["idempotency-key"];

if(!idempotencyKey){
throw new AppError("Idempotency key required",400);
}

const existingTransaction =
await checkIdempotency(idempotencyKey);

if(existingTransaction){

return res.status(
  existingTransaction.status === "failed"
    ? 409
    : ["processing", "pending"].includes(existingTransaction.status)
      ? 202
      : 200
).json({
  message:"Transaction already processed",
  status:existingTransaction.status,
  transaction:existingTransaction
});

}


if (
  !network ||
  !Number.isFinite(Number(amount)) ||
  Number(amount) <= 0
) {
  throw new AppError("Network and amount are required", 400);
}

const normalizedNetwork = String(network).trim().toUpperCase();

if (!["MTN", "AIRTEL", "GLO", "9MOBILE", "ETISALAT"].includes(normalizedNetwork)) {
  throw new AppError("Unsupported airtime network", 400);
}

// Validate phone numbers before wallet operations.
const userPhone = normalizePhone(req.user.phone);
const airtimePhone = normalizePhone(phone);

if (!/^\+234\d{10}$/.test(userPhone || "")) {
  throw new AppError("Invalid user phone number", 400);
}

if (!/^\+234\d{10}$/.test(airtimePhone || "")) {
  throw new AppError("Invalid recipient phone number", 400);
}

let wallet = await Wallet.findOne({
phone: userPhone
});


if(!wallet){

throw new AppError("Wallet not found", 404);

}


if(wallet.balance < Number(amount)){

throw new AppError("Insufficient wallet balance", 400);

}


// Create unique VTU request ID

const reference = "AIRTIME-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10);



const airtimeSetting = await AirtimeOverride.findOne({network: normalizedNetwork});

if(airtimeSetting && airtimeSetting.active === false){
throw new AppError("This airtime network is currently unavailable", 400);
}

const discount = Number(airtimeSetting?.discount || 0);

const providerAmount =
Number(amount) - (Number(amount) * discount / 100);





let providerResponse;

const balanceBefore = wallet.balance;

await checkFraudLimits({
  phone: airtimePhone,
  amount: Number(amount),
  type: "airtime",
  ip: req.ip,
  userAgent: req.headers["user-agent"]
});

// Reserve the transaction and debit the wallet atomically.
let transaction;
const session = await mongoose.startSession();
let insufficientBalance = false;

try {
  await session.withTransaction(async () => {
    const created = await Transaction.create([{
      phone: userPhone,
      recipientPhone: airtimePhone,
      type: "airtime",
      direction: "debit",
      amount: Number(amount),
      reference,
      idempotencyKey,
      service: "airtime",
      network: String(network).toUpperCase(),
      balanceBefore: Number(wallet.balance),
      balanceAfter: Number(wallet.balance),
      description: `${network} airtime purchase`,
      status: "processing"
    }], { session });

    transaction = created[0];

    const debitedWallet = await Wallet.findOneAndUpdate(
      {
        phone: userPhone,
        balance: { $gte: Number(amount) }
      },
      {
        $inc: { balance: -Number(amount) }
      },
      { new: true, session }
    );

    if (!debitedWallet) {
      insufficientBalance = true;
      throw new Error("INSUFFICIENT_AIRTIME_BALANCE");
    }

    wallet.balance = debitedWallet.balance;
    transaction.balanceAfter = Number(wallet.balance);

    await transaction.save({ session });
  });
} catch (error) {
  if (insufficientBalance) {
    throw new AppError("Insufficient wallet balance", 400);
  }

  if (error.code === 11000) {
    const existing = await checkIdempotency(idempotencyKey);

    if (existing) {
      return res.status(
        ["processing", "pending"].includes(existing.status)
          ? 202
          : existing.status === "failed"
            ? 409
            : 200
      ).json({
        message: "Transaction already exists",
        status: existing.status,
        transaction: existing
      });
    }
  }

  throw error;
} finally {
  await session.endSession();
}

// GSubz is the ONLY airtime provider.
try {
  providerResponse = await purchaseAirtime({
    phone: airtimePhone,
    network,
    amount: Number(amount),
    requestID: reference
  });
} catch (error) {
  console.log("GSubz airtime request error:", error.message);

  if (error.uncertain !== false) {
    await Transaction.findByIdAndUpdate(transaction._id, {
      status: "processing",
      providerResponse: {
        error: error.message,
        source: "gsubz",
        outcome: "uncertain"
      },
      description: `${network} airtime purchase awaiting provider confirmation`
    });

    return res.status(202).json({
      success: false,
      status: "processing",
      message: "Your airtime request is being verified. Please do not retry yet.",
      reference
    });
  }

  providerResponse = {
    status: "failed",
    source: "gsubz",
    message: error.message,
    definitiveFailure: true
  };
}

if (
  !providerResponse ||
  providerResponse.status !== "successful"
) {
  if (
    providerResponse?.status !== "failed" &&
    providerResponse?.definitiveFailure !== true
  ) {
    await Transaction.findByIdAndUpdate(transaction._id, {
      status: "processing",
      providerResponse: providerResponse || {
        source: "gsubz",
        outcome: "unknown"
      },
      description: `${network} airtime purchase awaiting provider confirmation`
    });

    return res.status(202).json({
      success: false,
      status: "processing",
      message: "Your airtime request is awaiting provider confirmation. Please do not retry yet.",
      reference
    });
  }
}

const finalization = await finalizeAirtime(reference, providerResponse);

if (finalization.status === "refunded") {
  wallet = await Wallet.findOne({ phone: userPhone });

  try {
    await createNotification(
      userPhone,
      "Airtime Purchase Failed",
      `Your ₦${Number(amount).toLocaleString()} has been refunded to your wallet.`,
      "warning"
    );
  } catch (error) {
    console.log("Airtime refund notification failed:", error.message);
  }

  throw new AppError("Airtime purchase failed. Your wallet has been refunded.", 400);
}

if (finalization.status !== "successful") {
  return res.status(202).json({
    success: false,
    status: "processing",
    message: "Your airtime request is awaiting confirmation.",
    reference
  });
}

transaction = finalization.transaction;
wallet = await Wallet.findOne({ phone: userPhone });
const airtime = await Airtime.findOne({ reference });

try {
  await createNotification(
    userPhone,
    "Airtime Purchase Successful",
    `₦${Number(amount).toLocaleString()} ${network} airtime purchased.`,
    "success",
    transaction._id
  );
} catch (error) {
  console.log("Airtime notification failed:", error.message);
}

if (req.user?.email) {
  try {
    await sendEmail(
      req.user.email,
      "Airtime Purchase Successful",
      `Your ₦${Number(amount).toLocaleString()} ${network} airtime purchase was successful.`
    );
  } catch (emailError) {
    console.log("Airtime email failed:", emailError.message);
  }
}

return res.json({
  success: true,
  status: "successful",
  message: "Airtime purchase successful",
  airtime,
  balance: wallet?.balance,
  providerResponse
});



}catch(error){

console.log(
"Airtime error:",
error.response?.data || error.message
);


res.status(error.statusCode || 500).json({
success:false,
message:getErrorMessage(error)
});

}


};




// Verify an existing airtime request. This never creates a purchase.
const verifyAirtime = async (req, res) => {
  try {
    const reference = String(req.params.reference || "").trim();
    const userPhone = normalizePhone(req.user?.phone);

    if (!reference || !userPhone) {
      return res.status(400).json({
        success: false,
        message: "Invalid airtime reference."
      });
    }

    const transaction = await Transaction.findOne({
      reference,
      phone: userPhone,
      type: "airtime",
      service: "airtime"
    });

    if (!transaction) {
      return res.status(404).json({
        success: false,
        message: "Airtime transaction not found."
      });
    }

    if (["successful", "refunded", "failed", "cancelled"].includes(transaction.status)) {
      return res.json({
        success: transaction.status === "successful",
        status: transaction.status,
        reference,
        message: "Airtime transaction already finalized."
      });
    }

    if (transaction.status !== "processing") {
      return res.status(202).json({
        success: false,
        status: "processing",
        reference,
        message: "Airtime transaction is awaiting confirmation."
      });
    }

    let verification;

    try {
      verification = await verifyGsubzAirtime({ requestID: reference });
    } catch (error) {
      console.log("GSubz airtime verification unavailable:", error.message);

      return res.status(202).json({
        success: false,
        status: "processing",
        reference,
        message: "Airtime verification is temporarily unavailable."
      });
    }

    if (!verification || verification.status === "processing") {
      return res.status(202).json({
        success: false,
        status: "processing",
        reference,
        message: "Your airtime request is still awaiting provider confirmation."
      });
    }

    const previousResponse = transaction.providerResponse || {};
    const providerResponse = {
      ...(
        typeof previousResponse === "object" && !Array.isArray(previousResponse)
          ? previousResponse
          : {}
      ),
      verification,
      source: "gsubz",
      status: verification.status,
      amountPaid:
        previousResponse.amountPaid ??
        verification.amountPaid ??
        verification.amount
    };

    const finalization = await finalizeAirtime(reference, providerResponse);

    if (finalization.status === "successful" || finalization.status === "refunded") {
      if (finalization.finalized) {
        try {
          await createNotification(
            userPhone,
            finalization.status === "successful"
              ? "Airtime Purchase Successful"
              : "Airtime Purchase Failed",
            finalization.status === "successful"
              ? "Your airtime purchase was successful."
              : "Your airtime purchase failed. Your wallet has been refunded.",
            finalization.status === "successful" ? "success" : "warning",
            finalization.transaction?._id
          );
        } catch (error) {
          console.log("Airtime verification notification failed:", error.message);
        }
      }

      const wallet = await Wallet.findOne({ phone: userPhone });

      return res.json({
        success: finalization.status === "successful",
        status: finalization.status,
        reference,
        balance: wallet?.balance,
        message: finalization.status === "successful"
          ? "Airtime purchase successful."
          : "Airtime failed and your wallet has been refunded."
      });
    }

    return res.status(202).json({
      success: false,
      status: "processing",
      reference,
      message: "Your airtime request is still awaiting confirmation."
    });
  } catch (error) {
    console.log("Airtime verification error:", error.message);

    return res.status(500).json({
      success: false,
      status: "processing",
      message: "Unable to verify airtime transaction right now."
    });
  }
};

module.exports = {
buyAirtime,
verifyAirtime
};