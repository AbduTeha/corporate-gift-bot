require("dotenv").config();
const http = require("http");
const { Bot, InlineKeyboard, session } = require("grammy");
const { conversations, createConversation } = require("@grammyjs/conversations");
const { RESTRICTED_KEYWORDS, GIFT_TYPES } = require("./config");

if (!process.env.BOT_TOKEN) {
  console.error("ERROR: BOT_TOKEN is missing in your .env file!");
  process.exit(1);
}

const bot = new Bot(process.env.BOT_TOKEN);

// Escape special HTML characters so usernames/emails never break Telegram formatting
function escapeHtml(text = "") {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function isRestricted(text) {
  const lowerText = text.toLowerCase();
  return RESTRICTED_KEYWORDS.some((word) => lowerText.includes(word));
}

function backKeyboard() {
  return new InlineKeyboard().text("⬅️ Back", "back");
}

function buildGiftKeyboard(selectedGifts) {
  const kb = new InlineKeyboard();
  GIFT_TYPES.forEach((gift, index) => {
    const isSelected = selectedGifts.includes(gift);
    const label = `${isSelected ? "✅" : "⬜"} ${gift}`;
    kb.text(label, `toggle_gift:${index}`).row();
  });
  kb.text("⬅️ Back", "back").text("Done ➡️", "gift_done");
  return kb;
}

// 1. Register session + conversations plugins
bot.use(session({ initial: () => ({}) }));
bot.use(conversations());

// 2. Step-by-step order form
async function orderForm(conversation, ctx) {
  const data = {
    fullName: "",
    companyName: "",
    industry: "",
    giftTypes: [],
    quantity: 0,
    phone: "",
    email: "Not provided",
  };

  let step = 1;

  while (step <= 7) {
    // --- STEP 1: Full Name ---
    if (step === 1) {
      await ctx.reply("Welcome! Let's get your corporate gift inquiry started.\n\n1. What is your full name?");
      const res = await conversation.waitFor("message:text");
      data.fullName = res.message.text.trim();
      step++;
    }

    // --- STEP 2: Company Name ---
    else if (step === 2) {
      await ctx.reply(
        `Nice to meet you, ${data.fullName}.\n\n2. What is the name of the company this order is for?`,
        { reply_markup: backKeyboard() }
      );
      const res = await conversation.waitFor(["message:text", "callback_query:data"]);

      if (res.callbackQuery) {
        await res.answerCallbackQuery();
        if (res.callbackQuery.data === "back") step--;
        continue;
      }
      data.companyName = res.message.text.trim();
      step++;
    }

    // --- STEP 3: Industry + Restricted Check ---
    else if (step === 3) {
      await ctx.reply(
        "3. What industry or type of business is the company in? (e.g., Tech, Banking, Construction)",
        { reply_markup: backKeyboard() }
      );
      const res = await conversation.waitFor(["message:text", "callback_query:data"]);

      if (res.callbackQuery) {
        await res.answerCallbackQuery();
        if (res.callbackQuery.data === "back") step--;
        continue;
      }
      data.industry = res.message.text.trim();

      if (isRestricted(data.companyName) || isRestricted(data.industry)) {
        await ctx.reply(
          "Thank you for reaching out. Unfortunately, due to our company policy, we are unable to provide corporate gift sets for businesses in this industry. We appreciate your understanding."
        );
        return;
      }
      step++;
    }

    // --- STEP 4: Multi-Select Gift Sets ---
    else if (step === 4) {
      await ctx.reply(
        "4. Which gift sets are you interested in?\nTap all that apply, then press <b>Done ➡️</b>.",
        { parse_mode: "HTML", reply_markup: buildGiftKeyboard(data.giftTypes) }
      );

      while (true) {
        const res = await conversation.waitFor("callback_query:data");
        const action = res.callbackQuery.data;

        if (action === "back") {
          await res.answerCallbackQuery();
          step--;
          break;
        }

        if (action === "gift_done") {
          if (data.giftTypes.length === 0) {
            await res.answerCallbackQuery({
              text: "Please select at least one gift set first!",
              show_alert: true,
            });
            continue;
          }
          await res.answerCallbackQuery();
          step++;
          break;
        }

        if (action.startsWith("toggle_gift:")) {
          const index = parseInt(action.split(":")[1], 10);
          const giftName = GIFT_TYPES[index];

          if (giftName) {
            if (data.giftTypes.includes(giftName)) {
              data.giftTypes = data.giftTypes.filter((g) => g !== giftName);
            } else {
              data.giftTypes.push(giftName);
            }
          }

          await res.answerCallbackQuery();
          await res.editMessageReplyMarkup({
            reply_markup: buildGiftKeyboard(data.giftTypes),
          });
        } else {
          await res.answerCallbackQuery();
        }
      }
    }

    // --- STEP 5: Quantity ---
    else if (step === 5) {
      await ctx.reply(
        `Selected: ${data.giftTypes.join(", ")}\n\n5. How many gift sets would you like to order in total? (Enter a number)`,
        { reply_markup: backKeyboard() }
      );

      while (true) {
        const res = await conversation.waitFor(["message:text", "callback_query:data"]);

        if (res.callbackQuery) {
          await res.answerCallbackQuery();
          if (res.callbackQuery.data === "back") {
            step--;
            break;
          }
          continue;
        }

        const parsed = parseInt(res.message.text.trim(), 10);
        if (!isNaN(parsed) && parsed > 0) {
          data.quantity = parsed;
          step++;
          break;
        }
        await ctx.reply("Please enter a valid number greater than 0 (e.g., 50).", {
          reply_markup: backKeyboard(),
        });
      }
    }

    // --- STEP 6: Phone Number ---
    else if (step === 6) {
      await ctx.reply("6. What is the best phone number to reach you?", {
        reply_markup: backKeyboard(),
      });
      const res = await conversation.waitFor(["message:text", "callback_query:data"]);

      if (res.callbackQuery) {
        await res.answerCallbackQuery();
        if (res.callbackQuery.data === "back") step--;
        continue;
      }
      data.phone = res.message.text.trim();
      step++;
    }

    // --- STEP 7: Email (Optional + Back) ---
    else if (step === 7) {
      const emailKb = new InlineKeyboard()
        .text("⬅️ Back", "back")
        .text("Skip Email ⏭️", "skip_email");

      await ctx.reply("7. What is your email address? (Optional — tap Skip if you prefer not to share)", {
        reply_markup: emailKb,
      });

      const res = await conversation.waitFor(["message:text", "callback_query:data"]);

      if (res.callbackQuery) {
        await res.answerCallbackQuery();
        if (res.callbackQuery.data === "back") {
          step--;
          continue;
        }
        if (res.callbackQuery.data === "skip_email") {
          data.email = "Not provided";
          step++;
          continue;
        }
        continue;
      }

      data.email = res.message.text.trim();
      step++;
    }
  }

  // --- Final Summary to Customer ---
  const summary =
    `✅ Thank you, ${data.fullName}! We have received your inquiry:\n\n` +
    `• Company: ${data.companyName} (${data.industry})\n` +
    `• Gift Sets: ${data.giftTypes.join(", ")}\n` +
    `• Quantity: ${data.quantity}\n` +
    `• Phone: ${data.phone}\n` +
    `• Email: ${data.email}\n\n` +
    `Our team will contact you shortly!`;

  await ctx.reply(summary);

  // --- Forward Lead to Sales Group ---
  const username = ctx.from?.username ? `@${ctx.from.username}` : "No username";
  const adminMessage =
    `📦 <b>New Corporate Gift Inquiry</b>\n\n` +
    `• <b>Name:</b> ${escapeHtml(data.fullName)}\n` +
    `• <b>Telegram:</b> ${escapeHtml(username)}\n` +
    `• <b>Company:</b> ${escapeHtml(data.companyName)}\n` +
    `• <b>Industry:</b> ${escapeHtml(data.industry)}\n` +
    `• <b>Gift Sets:</b> ${escapeHtml(data.giftTypes.join(", "))}\n` +
    `• <b>Quantity:</b> ${data.quantity}\n` +
    `• <b>Phone:</b> ${escapeHtml(data.phone)}\n` +
    `• <b>Email:</b> ${escapeHtml(data.email)}`;

  if (process.env.ADMIN_CHAT_ID) {
    try {
      await ctx.api.sendMessage(process.env.ADMIN_CHAT_ID, adminMessage, {
        parse_mode: "HTML",
      });
    } catch (err) {
      console.error("Failed to send order to admin group:", err.message);
    }
  }
}

bot.use(createConversation(orderForm));

bot.command("start", async (ctx) => {
  await ctx.conversation.enter("orderForm");
});

bot.command("chatid", async (ctx) => {
  await ctx.reply(`This chat's ID is: <code>${ctx.chat.id}</code>`, { parse_mode: "HTML" });
});

// Global error handler so the bot logs errors instead of crashing
bot.catch((err) => {
  console.error("Bot error:", err.error || err);
});

// Health-check server for Render
const PORT = process.env.PORT || 3000;
http.createServer((req, res) => {
  res.writeHead(200);
  res.end("Bot is alive!");
}).listen(PORT, () => console.log(`Health check server listening on port ${PORT}`));

bot.start();
console.log("Bot is running...");