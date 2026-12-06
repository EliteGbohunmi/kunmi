import { neon } from '@neondatabase/serverless';
import nodemailer from 'nodemailer';

const sql = neon(process.env.DATABASE_URL);

const WHATSAPP_LINK = 'https://chat.whatsapp.com/CF1MCB0wQWN5HfKCblj2UX?s=cl&p=a&iam=2';
const CHUNK = 90;

export default async function handler(req, res) {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) {
    res.status(500).json({ error: 'Email not configured' });
    return;
  }

  const rows = await sql`SELECT id, email FROM applications WHERE status IS NULL`;
  if (rows.length === 0) {
    res.status(200).json({ sent: 0, message: 'Nobody left in the Inbox' });
    return;
  }

  const transporter = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user, pass },
  });

  let sent = 0;
  const failedChunks = [];

  for (let i = 0; i < rows.length; i += CHUNK) {
    const group = rows.slice(i, i + CHUNK);
    try {
      await transporter.sendMail({
        from: `"Start With Kunmi" <${user}>`,
        to: user,
        bcc: group.map(r => r.email),
        subject: "You're in! Welcome to Start With Kunmi",
        text: `In case you missed the first mail,

Hi there,

Kunmi here!

I just reviewed your application, and I'm pleased to let you know that you have been accepted into Start With Kunmi!

I'm really excited to have you join us.

Over the next 12 months, we'll be learning, building, creating and figuring things out together. I have so much to share with you, but you have to be in firsttt.

I don't want this mail to be too long.
Welcome to SWK. I can't wait to see you on the inside.

Join us here:
${WHATSAPP_LINK}

Talk to you soon!

Yours in mastery,
KunmiTheGreat!`,
        html: `<p>In case you missed the first mail,</p>
<p>Hi there,</p>
<p>Kunmi here!</p>
<p>I just reviewed your application, and I'm pleased to let you know that you have been accepted into <strong>Start With Kunmi</strong>!</p>
<p>I'm really excited to have you join us.</p>
<p>Over the next 12 months, we'll be learning, building, creating and figuring things out together. I have so much to share with you, but you have to be in firsttt.</p>
<p>I don't want this mail to be too long.<br>Welcome to SWK. I can't wait to see you on the inside.</p>
<p>Join us here:<br><a href="${WHATSAPP_LINK}">${WHATSAPP_LINK}</a></p>
<p>Talk to you soon!</p>
<p>Yours in mastery,<br><strong>KunmiTheGreat!</strong></p>`,
      });

      const ids = group.map(r => r.id);
      await sql`UPDATE applications SET status = 'accepted' WHERE id = ANY(${ids})`;
      sent += group.length;
    } catch (err) {
      console.error('[SEND-ALL FAIL]', err.message);
      failedChunks.push(i / CHUNK + 1);
    }
  }

  res.status(200).json({ sent, total: rows.length, failedChunks });
}