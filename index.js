require("dotenv").config();
const { Bot, InlineKeyboard } = require("grammy");
const { conversations, createConversation } = require("@grammyjs/conversations");
const { RESTRICTED_KEYWORDS, GIFT_TYPES } = require("./config");

const bot = new Bot(process.env.BOT_TOKEN);

// Helper function to check if text contains any restricted industry word
function isRestricted(text) {
  const lowerText = text.toLowerCase();
  return RESTRICTED_KEYWORDS.some((word) => lowerText.includes(word));
}

// 1. Register the conversations plugin
bot.use(conversations());

// 2. Define the step-by-step intake form
async function orderForm(conversation, ctx) {
  // --- Question 1: Full Name ---
  await ctx.reply("Welcome! Let's get your corporate gift inquiry started.\n\n1. What is your full name?");
  const nameCtx = await conversation.waitFor("message:text");
  const fullName = nameCtx.message.text.trim();

  // --- Question 2: Company Name ---
  await ctx.reply(`Nice to meet you, ${fullName}.\n\n2. What is the name of the company this order is for?`);
  const companyCtx = await conversation.waitFor("message:text");
  const companyName = companyCtx.message.text.trim();

  // --- Question 3: Industry / Business Type ---
  await ctx.reply("3. What industry or type of business is the company in? (e.g., Tech, Banking, Construction)");
  const industryCtx = await conversation.waitFor("message:text");
  const industry = industryCtx.message.text.trim();

  // --- Restricted Industry Check ---
  if (isRestricted(companyName) || isRestricted(industry)) {
    await ctx.reply(
      "Thank you for reaching out. Unfortunately, due to our company policy, we are unable to provide corporate gift sets for businesses in this industry. We appreciate your understanding."
    );
    return; // Stops the conversation immediately
  }

  // --- Question 4: Gift Set Type (Inline Buttons) ---
  const giftKeyboard = new InlineKeyboard();
  GIFT_TYPES.forEach((gift) => {
    giftKeyboard.text(gift, `gift:${gift}`).row();
  });

  await ctx.reply("4. Which type of gift set are you interested in?", {
    reply_markup: giftKeyboard,
  });

  // Wait specifically for the user to click one of our gift buttons
  const giftCtx = await conversation.waitForCallbackQuery(/^gift:/);
  await giftCtx.answerCallbackQuery(); // Removes the loading spinner on the button
  const giftType = giftCtx.callbackQuery.data.replace("gift:", "");

  // --- Question 5: Quantity (Validated Number) ---
  let quantity;
  await ctx.reply(`Great choice (${giftType}).\n\n5. How many gift sets would you like to order? (Enter a number)`);
  while (true) {
    const qtyCtx = await conversation.waitFor("message:text");
    const parsed = parseInt(qtyCtx.message.text.trim(), 10);
    if (!isNaN(parsed) && parsed > 0) {
      quantity = parsed;
      break;
    }
    await ctx.reply("Please enter a valid number greater than 0 (e.g., 50).");
  }

  // --- Question 6: Phone Number ---
  await ctx.reply("6. What is the best phone number to reach you?");
  const phoneCtx = await conversation.waitFor("message:text");
  const phone = phoneCtx.message.text.trim();

  // --- Question 7: Email (Optional with Skip Button) ---
  const skipKeyboard = new InlineKeyboard().text("Skip Email", "skip_email");
  await ctx.reply("7. What is your email address? (Optional — tap Skip if you prefer not to share)", {
    reply_markup: skipKeyboard,
  });

  const emailCtx = await conversation.waitFor(["message:text", "callback_query:data"]);
  let email = "Not provided";

  if (emailCtx.callbackQuery?.data === "skip_email") {
    await emailCtx.answerCallbackQuery();
  } else if (emailCtx.message?.text) {
    email = emailCtx.message.text.trim();
  }

  // --- Final Summary ---
  const summary =
    `✅ Thank you, ${fullName}! We have received your inquiry:\n\n` +
    `• Company: ${companyName} (${industry})\n` +
    `• Gift Set: ${giftType}\n` +
    `• Quantity: ${quantity}\n` +
    `• Phone: ${phone}\n` +
    `• Email: ${email}\n\n` +
    `Our team will contact you shortly!`;

  await ctx.reply(summary);
}

// 3. Connect the conversation to the bot
bot.use(createConversation(orderForm));

// 4. Trigger the form when the user sends /start
bot.command("start", async (ctx) => {
  await ctx.conversation.enter("orderForm");
});

bot.start();
console.log("Bot is running...");