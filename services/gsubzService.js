require("dotenv").config();

const {
  recordProviderResult,
  canUseProvider
} = require("./providerMonitorService");

const BASE_URL = "https://api.gsubz.com";

const NETWORK_MAP = {
  MTN: "mtn",
  AIRTEL: "airtel",
  GLO: "glo",
  "9MOBILE": "etisalat",
  ETISALAT: "etisalat"
};

const toLocalPhone = (phone) => {
  let value = String(phone || "").trim();

  if (value.startsWith("+234")) {
    value = "0" + value.slice(4);
  } else if (value.startsWith("234")) {
    value = "0" + value.slice(3);
  }

  return value;
};

const recordResultSafely = async (result) => {
  try {
    await recordProviderResult(result);
  } catch (error) {
    console.log("GSubz monitoring skipped:", error.message);
  }
};

const DATA_SERVICES = [
  { serviceID: "mtn_sme", network: "MTN", category: "SME" },
  { serviceID: "mtn_gifting", network: "MTN", category: "Gifting" },
  { serviceID: "airtel_cg", network: "Airtel", category: "Corporate Gifting" },
  { serviceID: "airtel_gifting", network: "Airtel", category: "Gifting" },
  { serviceID: "airtel_sme", network: "Airtel", category: "SME" },
  { serviceID: "glo_data", network: "Glo", category: "Corporate Gifting" },
  { serviceID: "glo_sme", network: "Glo", category: "SME" },
  { serviceID: "etisalat_data", network: "9mobile", category: "Standard" }
];

const getDataPlans = async () => {
  const results = await Promise.allSettled(
    DATA_SERVICES.map(async service => {
      const url = new URL(`${BASE_URL}/api/plans/`);
      url.searchParams.set("service", service.serviceID);

      const response = await fetch(url, {
        signal: AbortSignal.timeout(30000)
      });

      if (!response.ok) {
        throw new Error(`GSubz ${service.serviceID} plans HTTP ${response.status}`);
      }

      const data = await response.json();

      if (!data || !Array.isArray(data.plans)) {
        throw new Error(`Invalid GSubz catalogue: ${service.serviceID}`);
      }

      return data.plans.map(plan => ({
        ...plan,
        network: service.network,
        service_name: service.network,
        category: service.category,
        provider: "gsubz",
        providerServiceId: service.serviceID,
        planField: data.PlanName
      }));
    })
  );

  const successful = results.filter(result => result.status === "fulfilled");
  const failed = results.filter(result => result.status === "rejected");

  for (const result of failed) {
    console.log("GSubz catalogue skipped:", result.reason?.message);
  }

  if (successful.length === 0) {
    throw new Error("All GSubz data catalogues are currently unavailable");
  }

  return successful.flatMap(result => result.value);
};

const purchaseData = async ({
  serviceID,
  planField,
  planValue,
  phone,
  requestID
}) => {
  const apiKey = process.env.GSUBZ_API_KEY;

  if (!apiKey) {
    const error = new Error("GSubz API key is missing");
    error.uncertain = false;
    throw error;
  }

  if (!serviceID || !["plan", "plan_id"].includes(planField) ||
      planValue === undefined || !phone || !requestID) {
    throw new Error("Missing or invalid GSubz data purchase details");
  }

  const available = await canUseProvider({
    provider: "gsubz",
    service: "data"
  });

  if (!available) {
    const error = new Error("GSubz data service is temporarily unavailable");
    error.uncertain = false;
    throw error;
  }

  const form = new FormData();
  form.append("serviceID", String(serviceID));
  form.append("plan", String(planValue));
  form.append("api", apiKey);
  form.append("amount", "");
  form.append("phone", toLocalPhone(phone));
  form.append("requestID", String(requestID));

  let response;

  try {
    response = await fetch(`${BASE_URL}/api/pay/`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(45000)
    });
  } catch (cause) {
    const error = new Error(
      cause.name === "TimeoutError"
        ? "GSubz data request timed out; verification required"
        : "GSubz data connection failed; verification required"
    );
    error.uncertain = true;
    error.cause = cause;
    throw error;
  }

  const data = await response.json().catch(() => null);

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    const error = new Error("GSubz returned an unreadable data response");
    error.uncertain = true;
    throw error;
  }

  if (!response.ok) {
    const error = new Error(
      data.message || data.error || `GSubz data HTTP ${response.status}`
    );
    error.uncertain = true;
    error.providerResponse = data;
    throw error;
  }

  const status = String(data.status || "").trim().toLowerCase();

  if (status === "failed") {
    return { ...data, source: "gsubz", definitiveFailure: true };
  }

  if (status !== "successful") {
    const error = new Error(data.message || "GSubz data purchase status is uncertain");
    error.uncertain = true;
    error.providerResponse = data;
    throw error;
  }

  await recordResultSafely({
    provider: "gsubz",
    service: "data",
    success: true
  });

  return { ...data, source: "gsubz" };
};

const purchaseAirtime = async ({
  network,
  phone,
  amount,
  requestID
}) => {
  const apiKey = process.env.GSUBZ_API_KEY;

  if (!apiKey) {
    const error = new Error("GSubz API key is missing");
    error.uncertain = false;
    throw error;
  }

  const serviceID =
    NETWORK_MAP[String(network).trim().toUpperCase()];

  if (!serviceID) {
    const error = new Error("Unsupported GSubz network");
    error.uncertain = false;
    throw error;
  }

  const localPhone = toLocalPhone(phone);

  if (!/^0\d{10}$/.test(localPhone)) {
    const error = new Error("Invalid Nigerian airtime phone number");
    error.uncertain = false;
    throw error;
  }

  if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) {
    const error = new Error("Invalid airtime amount");
    error.uncertain = false;
    throw error;
  }

  if (!requestID) {
    const error = new Error("GSubz request ID is required");
    error.uncertain = false;
    throw error;
  }

  const available = await canUseProvider({
    provider: "gsubz",
    service: "airtime"
  });

  if (!available) {
    const error = new Error("GSubz is temporarily unavailable");
    error.uncertain = false;
    throw error;
  }

  const startTime = Date.now();

  try {
    const form = new FormData();

    form.append("serviceID", serviceID);
    form.append("api", apiKey);
    form.append("amount", String(Number(amount)));
    form.append("phone", localPhone);
    form.append("requestID", String(requestID));

    const response = await fetch(`${BASE_URL}/api/pay/`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`
      },
      body: form,
      signal: AbortSignal.timeout(90000)
    });

    let data;

    try {
      data = await response.json();
    } catch {
      const error = new Error("GSubz returned an unreadable response");
      error.uncertain = true;
      throw error;
    }

    if (!data || typeof data !== "object" || Array.isArray(data)) {
      const error = new Error("GSubz returned an invalid response");
      error.uncertain = true;
      throw error;
    }

    if (data.status === "failed") {
      // A definitive purchase failure (for example, insufficient provider
      // balance) is not automatically a provider availability failure.
      return {
        ...data,
        source: "gsubz",
        definitiveFailure: true
      };
    }

    if (!response.ok) {
      const error = new Error(
        data.message || `GSubz HTTP error ${response.status}`
      );

      error.uncertain = true;
      error.providerResponse = data;
      throw error;
    }

    await recordResultSafely({
      provider: "gsubz",
      service: "airtime",
      success: data.status === "successful",
      responseTime: Date.now() - startTime
    });

    return {
      ...data,
      source: "gsubz"
    };

  } catch (error) {
    await recordResultSafely({
      provider: "gsubz",
      service: "airtime",
      success: false,
      responseTime: Date.now() - startTime,
      error: error.message
    });

    if (error.uncertain === undefined) {
      error.uncertain = true;
    }

    throw error;
  }
};


const verifyAirtime = async ({ requestID, transactionID } = {}) => {
  const apiKey = process.env.GSUBZ_API_KEY;

  if (!apiKey) {
    throw new Error("GSubz API key is missing");
  }

  if (!requestID && !transactionID) {
    throw new Error("GSubz verification requires a request ID or transaction ID");
  }

  const form = new FormData();
  form.append("api", apiKey);

  if (requestID) {
    form.append("requestID", String(requestID));
  } else {
    form.append("transactionID", String(transactionID));
  }

  const response = await fetch(`${BASE_URL}/api/verify/`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`
    },
    body: form,
    signal: AbortSignal.timeout(30000)
  });

  let data;

  try {
    data = await response.json();
  } catch {
    throw new Error("GSubz verification returned an unreadable response");
  }

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("GSubz verification returned an invalid response");
  }

  const status = String(data.status || "").trim().toUpperCase();

  // GSubz documents 404 + TRANSACTION_FAILED as a definitive failure.
  if (status === "TRANSACTION_FAILED" || status === "FAILED") {
    return {
      ...data,
      status: "failed",
      definitiveFailure: true,
      source: "gsubz"
    };
  }

  // A success status on a non-2xx response is not trusted.
  if (!response.ok) {
    return {
      ...data,
      status: "processing",
      source: "gsubz",
      outcome: "uncertain"
    };
  }

  if (status === "SUCCESS") {
    return {
      ...data,
      status: "successful",
      source: "gsubz"
    };
  }

  return {
    ...data,
    status: "processing",
    source: "gsubz",
    outcome: "uncertain"
  };
};

const verifyData = verifyAirtime;

module.exports = {
  purchaseAirtime,
  verifyAirtime,
  getDataPlans,
  purchaseData,
  verifyData
};
