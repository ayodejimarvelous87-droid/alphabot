const mongoose = require("mongoose");

const Transaction = require("../models/Transaction");
const Wallet = require("../models/wallet");
const Airtime = require("../models/Airtime");
const Profit = require("../models/Profit");
const { awardPurchaseCoins } = require("./abCoinService");

async function finalizeAirtime(reference, providerResponse) {
  if (!reference || !providerResponse) {
    throw new Error("Airtime finalization requires a reference and provider response");
  }

  const providerStatus = String(providerResponse.status || "").toLowerCase();

  if (!["successful", "failed"].includes(providerStatus)) {
    return {
      finalized: false,
      status: "processing"
    };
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
        reference,
        type: "airtime",
        service: "airtime"
      }).session(session);

      if (!transaction) {
        throw new Error("Airtime transaction not found");
      }

      if (transaction.status !== "processing") {
        result = {
          finalized: false,
          status: transaction.status,
          transaction
        };
        return;
      }

      const wallet = await Wallet.findOne({
        phone: transaction.phone
      }).session(session);

      if (!wallet) {
        throw new Error("Airtime wallet not found during finalization");
      }

      const amount = Number(transaction.amount);
      const balanceBefore = Number(wallet.balance);

      if (providerStatus === "failed") {
        const refundReference = `${reference}-REFUND`;

        const existingRefund = await Transaction.findOne({
          reference: refundReference
        }).session(session);

        if (!existingRefund) {
          wallet.balance += amount;
          await wallet.save({ session });

          await Transaction.create([{
            phone: transaction.phone,
            type: "refund",
            direction: "credit",
            amount,
            reference: refundReference,
            providerResponse,
            originalReference: reference,
            service: "airtime",
            network: transaction.network,
            balanceBefore,
            balanceAfter: Number(wallet.balance),
            description: "Automatic refund - confirmed airtime failure",
            status: "successful"
          }], { session });
        }

        transaction.status = "refunded";
        transaction.providerResponse = providerResponse;
        transaction.balanceAfter = Number(wallet.balance);
        transaction.description = "Airtime failed - wallet refunded";

        await transaction.save({ session });

        result = {
          finalized: true,
          status: "refunded",
          transaction
        };

        return;
      }

      const providerCost = Number(
        providerResponse.amountPaid ??
        providerResponse.amount ??
        amount
      );

      if (!Number.isFinite(providerCost) || providerCost < 0) {
        throw new Error("Invalid GSubz provider cost");
      }

      transaction.status = "successful";
      transaction.providerResponse = providerResponse;
      transaction.balanceAfter = balanceBefore;
      transaction.description = `${transaction.network} airtime purchase successful`;

      await transaction.save({ session });

      const existingAirtime = await Airtime.findOne({
        reference
      }).session(session);

      if (!existingAirtime) {
        await Airtime.create([{
          phone: transaction.phone,
          network: transaction.network,
          amount,
          providerCost,
          profit: amount - providerCost,
          source: "provider",
          reference,
          providerResponse,
          status: "successful"
        }], { session });
      }

      const existingProfit = await Profit.findOne({
        reference
      }).session(session);

      if (!existingProfit) {
        await Profit.create([{
          service: "airtime",
          customerAmount: amount,
          providerCost,
          profit: amount - providerCost,
          source: "provider",
          reference,
          phone: transaction.phone
        }], { session });
      }

      const cashback = Math.floor(amount * 0.005);

      if (cashback > 0) {
        const cashbackReference = `${reference}-CASHBACK`;

        const existingCashback = await Transaction.findOne({
          reference: cashbackReference
        }).session(session);

        if (!existingCashback) {
          const cashbackBalanceBefore = Number(wallet.balance);

          wallet.balance += cashback;
          await wallet.save({ session });

          await Transaction.create([{
            phone: transaction.phone,
            type: "cashback",
            direction: "credit",
            amount: cashback,
            reference: cashbackReference,
            providerResponse,
            balanceBefore: cashbackBalanceBefore,
            balanceAfter: Number(wallet.balance),
            description: "Airtime cashback reward",
            status: "successful"
          }], { session });
        }
      }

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
        console.log("Airtime coin reward needs reconciliation:", error.message);
      }
    }

    return result;
  } finally {
    await session.endSession();
  }
}

module.exports = {
  finalizeAirtime
};
