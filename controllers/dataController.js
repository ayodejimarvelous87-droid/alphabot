const mongoose = require("mongoose");
const AppError = require("../utils/AppError");
const Data = require("../models/Data");
const ProductOverride = require("../models/ProductOverride");
const Wallet = require("../models/wallet");
const Transaction = require("../models/Transaction");
const { createNotification } = require("../services/notificationService");
const normalizePhone = require("../utils/phone");
const getErrorMessage = require("../utils/errorHandler");

const {
checkIdempotency
} = require("../utils/idempotency");

const { purchaseData, verifyData } = require("../services/gsubzService");
const { checkFraudLimits } = require("../services/fraudDetectionService");
const { finalizeData } = require("../services/dataFinalizationService");



const buyData = async (req,res,next)=>{

try{


let {
network,
plan,
amount,
phone,
variation_id,
provider,
providerServiceId
}=req.body;


const idempotencyKey =
req.headers["idempotency-key"];

if(!idempotencyKey){
throw new AppError("Idempotency key required",400);
}

const existingTransaction =
await checkIdempotency(idempotencyKey);

if (existingTransaction) {

  if (
    normalizePhone(req.user.phone) !== existingTransaction.phone
  ) {
    throw new AppError("Transaction not found", 404);
  }

  const savedResponse = existingTransaction.providerResponse;

  if (
    existingTransaction.status === "processing" &&
    String(savedResponse?.status || "").trim().toLowerCase() === "successful"
  ) {

    if (
      !existingTransaction.dataPlan ||
      !Number.isFinite(Number(existingTransaction.providerCost))
    ) {
      throw new AppError(
        "Purchase recovery metadata is incomplete. Contact support.",
        500
      );
    }

    const recovery = await finalizeData(idempotencyKey, {
      plan: existingTransaction.dataPlan,
      providerCost: existingTransaction.providerCost,
      providerResponse: savedResponse
    });

    if (
      recovery.status === "successful" &&
      recovery.transaction
    ) {
      const recoveredData = await Data.findOne({
        reference: existingTransaction.reference
      });

      const recoveredWallet = await Wallet.findOne({
        phone: existingTransaction.phone
      });

      return res.json({
        success: true,
        status: "successful",
        message: "Data purchase successfully recovered",
        data: recoveredData,
        transaction: recovery.transaction,
        balance: recoveredWallet?.balance
      });
    }

    return res.status(202).json({
      success: true,
      status: "processing",
      message: "Data purchase finalization is still pending."
    });
  }

  return res.json({
    message:
      existingTransaction.status === "successful"
        ? "Transaction already processed"
        : existingTransaction.status === "processing"
          ? "Transaction is already being processed"
          : "Transaction already processed",
    transaction: existingTransaction
  });
}


console.log("DATA BUY RECEIVED:", {
  network,
  variation_id,
  providerServiceId,
  provider
});

if (!network || !variation_id) {
  throw new AppError("Network and variation_id are required", 400);
}




const providerKey =
  String(provider || "").trim().toLowerCase();

// Provider selection is exact.
// There is intentionally NO provider fallback.
const allowedProviders = new Set(["gsubz"]);

if (!allowedProviders.has(providerKey)) {
  throw new AppError(
    `Unsupported data provider: ${providerKey || "none"}`,
    400
  );
}

provider = providerKey;

const requestedNetwork =
  String(network || "").trim().toUpperCase();

if (!providerServiceId) {
  const matches = await ProductOverride.find({
    provider: providerKey,
    network: requestedNetwork,
    providerPlanId: String(variation_id)
  }).select("providerServiceId").lean();

  const serviceIds = [...new Set(
    matches.map(item => String(item.providerServiceId || "").trim()).filter(Boolean)
  )];

  if (serviceIds.length !== 1) {
    throw new AppError("Could not uniquely identify data plan service", 400);
  }

  providerServiceId = serviceIds[0];
}

const productId =
  `${providerKey}:${requestedNetwork}:${String(providerServiceId || "")}:${String(variation_id)}`;

// First try the exact ProductOverride identity.
let dataPrice = await ProductOverride.findOne({
  productId
});

// Exact GSubz provider, network, service and plan identity only.
// No alternate provider lookup or fallback.

console.log("DATAPRICE DEBUG:", {
  productId,
  provider:providerKey,
  network:requestedNetwork,
  variation_id,
  dataPrice
});

if(!dataPrice){
  throw new AppError("Invalid data plan",400);
}


if(
dataPrice.network &&
dataPrice.network.toUpperCase() !== network.toUpperCase()
){
  throw new AppError("Data plan network mismatch",400);
}


if(dataPrice.active === false){
  throw new AppError("Data plan unavailable",400);
}

const customerAmount = Number(dataPrice.sellingPrice);
const providerAmount = Number(dataPrice.providerPrice);

if(customerAmount <= 0 || providerAmount <= 0){
  throw new AppError("Invalid data plan price",400);
}

amount = customerAmount;


const userPhone = normalizePhone(req.user.phone);

const dataPhone =
normalizePhone(phone || req.user.phone);


if(!dataPhone){
throw new AppError("Invalid phone number",400);
}


await checkFraudLimits({

phone:userPhone,

amount:customerAmount,

type:"data",

ip:req.ip,

userAgent:req.headers["user-agent"]

});



const wallet = await Wallet.findOne({
phone:userPhone
});

console.log("WALLET FOUND DEBUG:", {
 userPhone,
 walletFound: !!wallet,
 walletPhone: wallet?.phone,
 walletBalance: wallet?.balance
});


if(!wallet){

throw new AppError("Wallet not found", 404);

}



console.log("WALLET CHECK DEBUG:", {
  userPhone,
  walletPhone: wallet?.phone,
  walletBalance: wallet?.balance,
  amount,
  customerAmount,
  variation_id,
  provider
});

if(wallet.balance < Number(amount)){

throw new AppError("Insufficient balance", 400);

}



const reference =
"DATA-" + Date.now();


let balanceBefore;
let reservationCreated = false;


// ---------------------------------------------------------
// Atomically reserve the idempotency key AND debit wallet.
// The unique idempotencyKey prevents concurrent requests
// from reaching the provider twice.
// ---------------------------------------------------------

const reservationSession =
await mongoose.startSession();

try {

await reservationSession.withTransaction(async () => {

  const existing =
    await Transaction.findOne({
      idempotencyKey
    }).session(reservationSession);

  if(existing){
    throw new AppError(
      "Transaction already processed",
      409
    );
  }


  const walletForUpdate =
    await Wallet.findOne({
      phone:userPhone,
      balance:{$gte:Number(amount)}
    }).session(reservationSession);

  if(!walletForUpdate){
    throw new AppError(
      "Insufficient balance",
      400
    );
  }


  balanceBefore =
    walletForUpdate.balance;


  walletForUpdate.balance -= Number(amount);

  await walletForUpdate.save({
    session:reservationSession
  });


  await Transaction.create([{

    phone:userPhone,

    type:"data",

    direction:"debit",

    amount:Number(amount),

    reference,

    idempotencyKey,

    providerResponse:null,

    service:"data",

    dataPlan:String(plan),

    dataPhone,

    providerCost:providerAmount,

    providerServiceId:String(dataPrice.providerServiceId),

    providerPlanField:String(dataPrice.providerPlanField),

    providerPlanId:String(dataPrice.providerPlanId || variation_id),

    network:String(network).toUpperCase(),

    balanceBefore,

    balanceAfter:walletForUpdate.balance,

    description:`${network} data purchase`,

    status:"processing"

  }], {
    session:reservationSession
  });


  reservationCreated = true;

});

} catch(error) {

  // A concurrent request may have won the unique
  // idempotencyKey race. Return that transaction instead
  // of allowing another provider purchase.

  if(error?.code === 11000){

    const existing =
      await Transaction.findOne({
        idempotencyKey
      });

    if(existing){

      return res.json({
        message:"Transaction already processed",
        transaction:existing
      });

    }

  }

  throw error;

} finally {

  await reservationSession.endSession();

}


if(!reservationCreated){

  throw new AppError(
    "Unable to reserve transaction",
    500
  );

}

// The wallet was already atomically debited during reservation.
// Reload it so later balance calculations use the reserved balance.



let providerResponse;

try {

  providerResponse = await purchaseData({
    serviceID: dataPrice.providerServiceId,
    planField: dataPrice.providerPlanField,
    planValue: dataPrice.providerPlanId || variation_id,
    phone: dataPhone,
    requestID: idempotencyKey
  });

  console.log("GSUBZ DATA RESPONSE:", JSON.stringify(providerResponse, null, 2));

  if (
    !providerResponse ||
    String(providerResponse.status || "").trim().toLowerCase() !== "successful"
  ) {
    const providerError = new Error(
      providerResponse?.message ||
      providerResponse?.error ||
      "GSubz data purchase failed"
    );

    providerError.providerResponse = providerResponse;
    providerError.providerCode =
      providerResponse?.code ||
      providerResponse?.error_code ||
      providerResponse?.status;

    throw providerError;
  }

}catch(error){

console.log("REAL DATA ERROR:", error.message);
console.log(
  "REAL DATA ERROR OBJECT:",
  JSON.stringify(error, null, 2)
);

console.log(
  "GSUBZ PROVIDER RESPONSE:",
  JSON.stringify(error.providerResponse || null, null, 2)
);
console.log("GSUBZ PROVIDER ERROR CODE:", error.providerCode || null);

console.log(
  "REAL DATA ERROR RESPONSE:",
  JSON.stringify(error.response?.data, null, 2)
);

console.log(
  "REAL DATA ERROR STATUS:",
  error.response?.status
);

console.log(
  "REAL DATA ERROR HEADERS:",
  JSON.stringify(error.response?.headers, null, 2)
);


if (error.uncertain) {
  try {
    const verification = await verifyData({
      requestID: idempotencyKey
    });

    if (verification.status === "successful") {
      providerResponse = verification;
      error.verifiedSuccess = true;
    } else if (verification.status === "failed") {
      error.uncertain = false;
    }
  } catch (verificationError) {
    console.log("GSUBZ DATA VERIFICATION ERROR:", verificationError.message);
  }

  if (!error.verifiedSuccess && error.uncertain) {
    await Transaction.findOneAndUpdate(
      { idempotencyKey },
      {
        $set: {
          status: "processing",
          providerResponse: {
            error: error.message,
            verificationPending: true
          }
        }
      }
    );

    return res.status(202).json({
      success: true,
      status: "processing",
      message: "Your data purchase is being verified. Please check again shortly."
    });
  }
}

if (!error.verifiedSuccess) {

let refundTransaction = null;

const recoverySession =
await mongoose.startSession();

try {

await recoverySession.withTransaction(async () => {

  // Lock the original transaction so a retry/recovery
  // cannot refund the same purchase twice.

  const originalTransaction =
    await Transaction.findOne({
      idempotencyKey
    }).session(recoverySession);

  if(!originalTransaction){

    throw new Error(
      "Original data transaction not found during refund"
    );

  }


  // If another recovery already completed the refund,
  // do absolutely nothing again.

  if(originalTransaction.status === "refunded"){

    return;

  }


  const existingRefund =
    await Transaction.findOne({
      originalReference:reference,
      type:"refund"
    }).session(recoverySession);

  if(existingRefund){

    await Transaction.updateOne(
      {_id:originalTransaction._id},
      {
        $set:{
          status:"refunded",
          providerResponse:
            providerResponse || {
              error:error.message
            }
        }
      },
      {
        session:recoverySession
      }
    );

    refundTransaction = existingRefund;

    return;

  }


  const walletForRefund =
    await Wallet.findOne({
      phone:userPhone
    }).session(recoverySession);

  if(!walletForRefund){

    throw new Error(
      "Wallet not found during automatic refund"
    );

  }


  const refundBalanceBefore =
    walletForRefund.balance;


  walletForRefund.balance += Number(amount);

  await walletForRefund.save({
    session:recoverySession
  });


  await Transaction.updateOne(
    {_id:originalTransaction._id},
    {
      $set:{
        status:"refunded",
        providerResponse:
          providerResponse || {
            error:error.message
          },
        balanceAfter:walletForRefund.balance
      }
    },
    {
      session:recoverySession
    }
  );


  const createdRefund =
    await Transaction.create([{

      phone:userPhone,

      type:"refund",

      direction:"credit",

      amount:Number(amount),

      reference:`${reference}-REFUND`,

      originalReference:reference,

      service:"data",

      network:String(network).toUpperCase(),

      balanceBefore:refundBalanceBefore,

      balanceAfter:walletForRefund.balance,

      description:"Automatic refund - Data failed",

      status:"successful"

    }], {
      session:recoverySession
    });


  refundTransaction = createdRefund[0];

});

} finally {

  await recoverySession.endSession();

}


if(refundTransaction){

  await createNotification(
    userPhone,
    "Data Purchase Failed",
    `Your ₦${Number(amount).toLocaleString()} has been refunded to your wallet.`,
    "warning",
    refundTransaction._id
  );

}


console.log("DATA PURCHASE ERROR:", error.message);
console.log(
  "DATA PURCHASE FULL ERROR:",
  JSON.stringify(error.response?.data || error,null,2)
);

const failedTransaction = await Transaction.findOne({
  idempotencyKey
});

const finalWallet = await Wallet.findOne({
  phone: userPhone
});

return res.status(400).json({
  success: false,
  status: "failed",
  message: error.message || "Data purchase failed",
  reference: failedTransaction?.reference || reference,
  phone: dataPhone,
  network: String(network).toUpperCase(),
  plan: String(plan),
  amount: Number(amount),
  transaction: failedTransaction,
  balance: finalWallet?.balance
});
}
}




const savedProviderResponse =
  await Transaction.findOneAndUpdate(
    {
      idempotencyKey,
      status: "processing"
    },
    {
      $set: {
        providerResponse
      }
    },
    {
      returnDocument: "after"
    }
  );

if (!savedProviderResponse) {
  throw new AppError(
    "Could not save confirmed GSubz response",
    500
  );
}

const providerCost =
  Number(dataPrice.providerPrice || amount);

const finalization = await finalizeData(idempotencyKey, {
  plan,
  providerCost,
  providerResponse
});

if (
  finalization.status !== "successful" ||
  !finalization.transaction
) {
  throw new AppError(
    "Data purchase finalization is still pending",
    202
  );
}

const data = await Data.findOne({ reference });

if (!data) {
  throw new AppError(
    "Successful data record not found",
    500
  );
}

const transaction = finalization.transaction;

const refreshedWallet = await Wallet.findOne({
  phone: userPhone
});

if (!refreshedWallet) {
  throw new AppError(
    "Wallet not found while completing data transaction",
    500
  );
}

await createNotification(

userPhone,

"Data Purchase Successful",

`${network} data plan purchased.`,

"success",

transaction._id

);




if(req.user?.email){

  try{

    await sendEmail(
      req.user.email,
      "Data Purchase Successful",
      `Your ${network} data plan purchase was successful.`
    );

  }catch(emailError){

    console.log(
      "Data email failed:",
      emailError.message
    );

  }

}


res.json({

success: true,

status: transaction.status,

message: "Data purchase successful",

data,

transaction,

balance: refreshedWallet.balance,

providerResponse

});



}catch(error){
console.log("REAL DATA ERROR:", error.message);
console.log("REAL DATA ERROR OBJECT:", JSON.stringify(error, null, 2));


console.log(
"Data error:",
error.response?.data || error.message
);



next(error);


}

};



module.exports = {
buyData
};
