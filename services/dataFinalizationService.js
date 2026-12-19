const mongoose = require("mongoose");

const Transaction = require("../models/Transaction");
const Wallet = require("../models/wallet");
const Data = require("../models/Data");
const Profit = require("../models/Profit");
const { awardPurchaseCoins } = require("./abCoinService");

async function finalizeData(idempotencyKey, {
  plan,
  providerCost,
  providerResponse
} = {}) {
  if (!idempotencyKey || !providerResponse) {
    throw new Error("Data finalization requires an idempotency key and provider response");
  }

  if (String(providerResponse.status || "").toLowerCase() !== "successful") {
    throw new Error("Only confirmed successful data purchases can be finalized");
  }

  const cost = Number(providerCost);

  if (!Number.isFinite(cost) || cost < 0) {
    throw new Error("Invalid GSubz data provider cost");
  }

  const session = await mongoose.startSession();

  let result = {
    finalized: false,
    status: "processing",
    transaction: null
  };

  try {
    await session.withTransaction(async () => {
      const transaction = await Transaction.findOne({
        idempotencyKey,
        type: "data",
        service: "data"
      }).session(session);

      if (!transaction) {
        throw new Error("Data transaction not found during finalization");
      }

      if (transaction.status !== "processing") {
        result = {
          finalized: transaction.status === "successful",
          status: transaction.status,
          transaction
        };
        return;
      }

      const wallet = await Wallet.findOne({
        phone: transaction.phone
      }).session(session);

      if (!wallet) {
        throw new Error("Data wallet not found during finalization");
      }

      const amount = Number(transaction.amount);
      const reference = transaction.reference;

      if (!Number.isFinite(amount) || amount <= 0 || !reference || !plan) {
        throw new Error("Invalid data transaction details during finalization");
      }

      const existingData = await Data.findOne({
        reference
      }).session(session);

      if (!existingData) {
        await Data.create([{
          plan,
          phone: transaction.dataPhone || transaction.phone,
          network: transaction.network,
          amount,
          reference,
          status: "successful"
        }], { session });
      }

      const existingProfit = await Profit.findOne({
        service: "data",
        reference
      }).session(session);

      if (!existingProfit) {
        await Profit.create([{
          service: "data",
          customerAmount: amount,
          providerCost: cost,
          profit: amount - cost,
          source: "provider",
          reference,
          phone: transaction.phone
        }], { session });
      }

      transaction.status = "successful";
      transaction.providerResponse = providerResponse;
      transaction.vtuRequestId =
        providerResponse?.reference ||
        providerResponse?.request_id ||
        reference;

      const orderId =
        providerResponse?.data?.order ||
        providerResponse?.order_id;

      if (orderId) {
        transaction.vtuOrderId = orderId;
      }

      transaction.balanceAfter = Number(wallet.balance);
      transaction.description = `${transaction.network} data purchase`;

      await transaction.save({ session });

      result = {
        finalized: true,
        status: "successful",
        transaction
      };
    });

    if (result.status === "successful" && result.transaction) {
      try {
        await awardPurchaseCoins(result.transaction);
      } catch (error) {
        console.log("Data coin reward needs reconciliation:", error.message);
      }
    }

    return result;
  } finally {
    await session.endSession();
  }
}

module.exports = {
  finalizeData
};
