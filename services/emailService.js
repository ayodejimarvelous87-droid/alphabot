const axios = require("axios");

const sendEmail = async (to, subject, text) => {
  try {
    const response = await axios.post(
      "https://api.brevo.com/v3/smtp/email",
      {
        sender: {
          name: "AlphaBot",
          email: process.env.EMAIL_USER
        },
        to: [{ email: to }],
        subject,
        textContent: text
      },
      {
        headers: {
          "api-key": process.env.BREVO_API_KEY,
          "Content-Type": "application/json",
          Accept: "application/json"
        },
        timeout: 20000
      }
    );

    console.log("BREVO EMAIL SENT:", response.data.messageId);
    return response.data;
  } catch (error) {
    console.log(
      "BREVO EMAIL ERROR:",
      error.response?.data || error.message
    );
    throw error;
  }
};

module.exports = sendEmail;
