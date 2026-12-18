require("dotenv").config();
const { Bot, InlineKeyboard } = require("grammy");
const { conversations, createConversation } = require("@grammyjs/conversations");
const { RESTRICTED_KEYWORDS, GIFT_TYPES } = require("./config");

const bot = new Bot(process.env.BOT_TOKEN);

function isRestricted(text) {
  const lowerText = text.toLowerCase();
  return RESTRICTED_KEYWORDS.some((word) => lowerText.includes(word));
}

// Reusable keyboard with just a Back button
function backKeyboard() {
  return new InlineKeyboard().text("⬅️ Back", "back");
}

// Builds the multi-select gift keyboard with live checkmarks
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

bot.use(conversations());

async function orderForm(conversation, ctx) {
  // Store all answers in one object so going back preserves previous choices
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
    // --- STEP 1: Full Name (No Back button on the first question) ---
    if (step === 1) {
      await ctx.reply("Welcome! Let's get your corporate gift inquiry started.\n\n1. What is your full name?");
      const res = await conversation.waitFor("message:text");
      data.fullName = res.message.text.trim();
      step++;
    }

    // --- Forward Lead to Sales Group ---
  const username = ctx.from?.username ? `@${ctx.from.username}` : "No username";
  const adminMessage =
    `📦 **New Corporate Gift Inquiry**\n\n` +
    `• **Name:** ${data.fullName}\n` +
    `• **Telegram:** ${username}\n` +
    `• **Company:** ${data.companyName}\n` +
    `• **Industry:** ${data.industry}\n` +
    `• **Gift Sets:** ${data.giftTypes.join(", ")}\n` +
    `• **Quantity:** ${data.quantity}\n` +
    `• **Phone:** ${data.phone}\n` +
    `• **Email:** ${data.email}`;

  if (process.env.ADMIN_CHAT_ID) {
    try {
      await ctx.api.sendMessage(process.env.ADMIN_CHAT_ID, adminMessage, {
        parse_mode: "Markdown",
      });
    } catch (err) {
      console.error("Failed to send order to admin group:", err.message);
    }
  }

    // --- STEP 2: Company Name ---
    else if (step === 2) {
      await ctx.reply(
        `Nice to meet you, ${data.fullName}.\n\n2. What is the name of the company this order is for?`,
        { reply_markup: backKeyboard() }
      );
      const res = await conversation.waitFor(["message:text", "callback_query:data"]);

      if (res.callbackQuery?.data === "back") {
        await res.answerCallbackQuery();
        step--;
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

      if (res.callbackQuery?.data === "back") {
        await res.answerCallbackQuery();
        step--;
        continue;
      }
      data.industry = res.message.text.trim();

      // Check restricted industries
      if (isRestricted(data.companyName) || isRestricted(data.industry)) {
        await ctx.reply(
          "Thank you for reaching out. Unfortunately, due to our company policy, we are unable to provide corporate gift sets for businesses in this industry. We appreciate your understanding."
        );
        return; // End conversation immediately
      }
      step++;
    }

    // --- STEP 4: Multi-Select Gift Sets ---
    else if (step === 4) {
      await ctx.reply(
        "4. Which gift sets are you interested in?\nTap all that apply, then press **Done ➡️**.",
        { parse_mode: "Markdown", reply_markup: buildGiftKeyboard(data.giftTypes) }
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

          if (data.giftTypes.includes(giftName)) {
            // Remove if already selected
            data.giftTypes = data.giftTypes.filter((g) => g !== giftName);
          } else {
            // Add if not selected
            data.giftTypes.push(giftName);
          }

          await res.answerCallbackQuery();
          // Update the checkboxes in place
          await res.editMessageReplyMarkup({
            reply_markup: buildGiftKeyboard(data.giftTypes),
          });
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

        if (res.callbackQuery?.data === "back") {
          await res.answerCallbackQuery();
          step--;
          break;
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

      if (res.callbackQuery?.data === "back") {
        await res.answerCallbackQuery();
        step--;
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

      if (res.callbackQuery?.data === "back") {
        await res.answerCallbackQuery();
        step--;
        continue;
      }

      if (res.callbackQuery?.data === "skip_email") {
        await res.answerCallbackQuery();
        data.email = "Not provided";
      } else {
        data.email = res.message.text.trim();
      }
      step++;
    }
  }

  // --- Final Summary ---
  const summary =
    `✅ Thank you, ${data.fullName}! We have received your inquiry:\n\n` +
    `• Company: ${data.companyName} (${data.industry})\n` +
    `• Gift Sets: ${data.giftTypes.join(", ")}\n` +
    `• Quantity: ${data.quantity}\n` +
    `• Phone: ${data.phone}\n` +
    `• Email: ${data.email}\n\n` +
    `Our team will contact you shortly!`;

  await ctx.reply(summary);
}

bot.use(createConversation(orderForm));

bot.command("start", async (ctx) => {
  await ctx.conversation.enter("orderForm");
});
// Temporary helper command to find any chat's ID
bot.command("chatid", async (ctx) => {
  await ctx.reply(`This chat's ID is: \`${ctx.chat.id}\``, { parse_mode: "Markdown" });
});
bot.start();
console.log("Bot is running...");

const http = require("http");
const PORT = process.env.PORT || 3000;

http.createServer((req, res) => {
  res.writeHead(200);
  res.end("Bot is alive!");
}).listen(PORT, () => console.log(`Health check server listening on port ${PORT}`));