const { getDataPlans: fetchGsubzDataPlans } = require("../services/gsubzService");
const ProductOverride = require("../models/ProductOverride");

function calculateSellingPrice(cost) {
  cost = Number(cost);
  let price;

  if (cost <= 500) price = cost + 30;
  else if (cost <= 2000) price = cost + 60;
  else if (cost <= 5000) price = cost + 120;
  else price = cost + (cost * 0.025) + 2;

  return Math.round(price);
}

const getDataPlans = async (req, res) => {
  try {
    const providerPlans = await fetchGsubzDataPlans();
    const existingOverrides = await ProductOverride.find({ provider: "gsubz" });
    const overrideMap = new Map(
      existingOverrides.map(item => [item.productId, item])
    );

    const plans = [];
    const updates = [];

    for (const source of providerPlans) {
      const providerPlanId = String(source.value ?? "").trim();
      const providerServiceId = String(source.providerServiceId ?? "").trim();
      const providerPlanField = String(source.planField ?? "").trim();
      const providerPrice = Number(source.api_price);
      const name = String(source.displayName ?? "").trim();
      const network = String(source.network ?? "").trim().toUpperCase();

      if (!providerPlanId || !providerServiceId ||
          !["plan", "plan_id"].includes(providerPlanField) ||
          !Number.isFinite(providerPrice) || providerPrice <= 0 ||
          !name || !network) continue;

      const productId = `gsubz:${network}:${providerServiceId}:${providerPlanId}`;
      const existing = overrideMap.get(productId);
      const sellingPrice = existing?.priceOverridden
        ? Number(existing.sellingPrice)
        : calculateSellingPrice(providerPrice);

      updates.push({
        updateOne: {
          filter: { productId },
          update: {
            $set: {
              provider: "gsubz",
              providerPlanId,
              providerServiceId,
              providerPlanField,
              network,
              category: String(source.category || "Standard"),
              name,
              datasize: name,
              validity: String(source.validity || source.duration || ""),
              providerPrice,
              sellingPrice,
              priceOverridden: existing?.priceOverridden === true,
              active: existing ? existing.active !== false : true
            }
          },
          upsert: true
        }
      });

      plans.push({
        ...source,
        provider: "gsubz",
        providerPlanId,
        providerServiceId,
        providerPlanField,
        variation_id: providerPlanId,
        network,
        service_name: network,
        name,
        data_plan: name,
        datasize: name,
        providerPrice,
        costPrice: providerPrice,
        sellingPrice,
        reseller_price: sellingPrice,
        display_price: sellingPrice,
        price: sellingPrice,
        productId
      });
    }

    if (updates.length) {
      await ProductOverride.bulkWrite(updates, { ordered: false });
    }

    const savedOverrides = await ProductOverride.find({ provider: "gsubz" });
    const savedMap = new Map(
      savedOverrides.map(item => [item.productId, item])
    );

    const grouped = {};

    for (const plan of plans) {
      const override = savedMap.get(plan.productId);
      if (!override || override.active === false) continue;

      const sellingPrice = Number(override.sellingPrice);
      if (!Number.isFinite(sellingPrice) || sellingPrice <= 0) continue;

      const outputPlan = {
        ...plan,
        display_price: sellingPrice,
        reseller_price: sellingPrice,
        sellingPrice,
        price: sellingPrice
      };

      if (!grouped[plan.network]) grouped[plan.network] = {};

      const category = String(plan.category || "Standard");
      if (!grouped[plan.network][category]) {
        grouped[plan.network][category] = [];
      }

      grouped[plan.network][category].push(outputPlan);
    }

    return res.json({ success: true, providers: grouped });

  } catch (error) {
    console.error("GSubz data catalogue error:", error.message);
    return res.status(500).json({
      message: error.message || "Unable to load data plans"
    });
  }
};

module.exports = {
  getDataPlans
};
