import { useEffect, useState } from 'react'
import emailjs from '@emailjs/browser'
import { supabase } from './supabase'
import waterImage from './imports/image.png'
import icedTeaImage from './imports/image-1.png'
import cokeImage from './imports/image-2.png'
import mountainDewImage from './imports/image-3.png'
import royalImage from './imports/image-4.png'
import spriteImage from './imports/image-5.png'
import c2Image from './imports/image-6.png'
import lemonTowerImage from './imports/image-7.png'

/* ─── Types ─────────────────────────────────────────── */
type Page = 'home' | 'auth' | 'reserve' | 'admin'

interface User { name: string; email: string }

interface OrderItem {
  name: string; quantity: number; unitPrice: number
}

interface Reservation {
  id: number; name: string; email: string; phone: string
  date: string; time: string; guests: number; note: string; createdAt: string
  order?: OrderItem[]; orderTotal?: number
}

/* ─── Helpers ────────────────────────────────────────── */
function to12hr(t: string) {
  if (!t) return ''
  const [hStr, mStr] = t.split(':')
  let h = parseInt(hStr, 10)
  const m = mStr || '00'
  const ampm = h >= 12 ? 'PM' : 'AM'
  if (h === 0) h = 12
  else if (h > 12) h -= 12
  return `${h}:${m} ${ampm}`
}

function formatPrice(amount: number) {
  return new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 }).format(amount)
}

function orderSummary(order?: OrderItem[]) {
  return order?.map(item => `${item.quantity}× ${item.name}`).join(', ') || 'No pre-order'
}

/* ─── Supabase helpers ───────────────────────────────── */
function toUser(u: { email?: string; user_metadata?: Record<string, unknown> } | null | undefined): User {
  const email = u?.email || ''
  const metaName = typeof u?.user_metadata?.name === 'string' ? (u.user_metadata.name as string) : ''
  return { name: metaName || email.split('@')[0] || 'Guest', email }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function fromRow(row: any): Reservation {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    date: row.date,
    time: String(row.time).slice(0, 5),
    guests: row.guests,
    note: row.note || '',
    order: row.pre_order || [],
    orderTotal: Number(row.order_total || 0),
    createdAt: new Date(row.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }),
  }
}

function friendlyAuthError(err: { message?: string; status?: number } | null | undefined) {
  const msg = (err?.message || '').toLowerCase()
  if (err?.status === 429 || msg.includes('rate limit') || msg.includes('too many')) {
    return 'Too many attempts. Please wait a few minutes and try again.'
  }
  return 'Something went wrong. Please try again.'
}

const EMAILJS_SERVICE_ID = 'service_j9yy4o3'
const EMAILJS_TEMPLATE_ID = 'template_ca1d29j'
const EMAILJS_PUBLIC_KEY = '49aqoo6T6aFgVGG6B'
const EMAIL_CODE_EXPIRY_MS = 5 * 60 * 1000

function generateVerificationCode() {
  const values = new Uint32Array(1)
  crypto.getRandomValues(values)
  return String(100000 + (values[0] % 900000))
}

async function sendEmailJsVerification(user: User, code: string) {
  await emailjs.send(
    EMAILJS_SERVICE_ID,
    EMAILJS_TEMPLATE_ID,
    {
      to_email: user.email,
      to_name: user.name || user.email.split('@')[0],
      subject: 'Verify your JM Pizza Store account',
      message: `Your JM Pizza Store verification code is ${code}. It expires in 5 minutes.`,
      code,
    },
    { publicKey: EMAILJS_PUBLIC_KEY },
  )
}

async function sendCustomerNotification({
  email,
  name,
  subject,
  message,
}: {
  email: string
  name: string
  subject: string
  message: string
}) {
  try {
    await emailjs.send(
      EMAILJS_SERVICE_ID,
      EMAILJS_TEMPLATE_ID,
      {
        to_email: email,
        to_name: name || email.split('@')[0],
        subject,
        message,
        // Keeps the existing verification-style EmailJS template compatible
        // until it is updated to render the general message field.
        code: message,
      },
      { publicKey: EMAILJS_PUBLIC_KEY },
    )
  } catch (notificationError) {
    // A notification failure must never roll back a successful Supabase action.
    console.error('EmailJS notification failed:', notificationError)
  }
}

function sendWelcomeEmail(user: User) {
  return sendCustomerNotification({
    email: user.email,
    name: user.name,
    subject: 'Welcome to JM Pizza Store',
    message: `Welcome to JM Pizza Store, ${user.name || 'pizza lover'}! Your email is verified and your account is ready. You can now reserve a table and pre-order your favorite pizzas and drinks.`,
  })
}

function sendReservationEmail(user: User, reservation: Omit<Reservation, 'id' | 'createdAt'>) {
  const preOrder = reservation.order?.length
    ? `${orderSummary(reservation.order)} (${formatPrice(reservation.orderTotal || 0)})`
    : 'No food or drink pre-order'
  return sendCustomerNotification({
    email: user.email,
    name: user.name,
    subject: 'Your JM Pizza Store reservation is confirmed',
    message: `Your table for ${reservation.guests} ${reservation.guests === 1 ? 'guest' : 'guests'} is confirmed for ${reservation.date} at ${to12hr(reservation.time)}. Pre-order: ${preOrder}. JM Pizza Store, Paling-Paling, Dalaguete, Cebu · 09777832117.`,
  })
}

const TIME_SLOTS = [
  '11:00','12:00','13:00','14:00',
  '17:00','18:00','18:30','19:00','19:30','20:00','20:30','21:00',
]

const PIZZA_ITEMS = [
  { category: 'Pizza', name: 'Hawaiian',         desc: 'Tomato sauce, mozzarella, smoked ham & sweet pineapple chunks — the classic sweet-savory combo', price: 339, img: 'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?w=400&h=300&fit=crop&auto=format' },
  { category: 'Pizza', name: 'Pepperoni',        desc: 'Loaded with double-layered pepperoni, mozzarella & tangy tomato sauce — a crowd favorite',       price: 359, img: 'https://images.unsplash.com/photo-1628840042765-356cda07504e?w=400&h=300&fit=crop&auto=format' },
  { category: 'Pizza', name: 'Smoky BBQ',        desc: 'Rich BBQ sauce base, grilled chicken, red onions, corn & mozzarella with a smoky finish',       price: 369, img: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=400&h=300&fit=crop&auto=format' },
  { category: 'Pizza', name: 'Meat Lovers',      desc: 'Pepperoni, Italian sausage, ground beef, crispy bacon & mozzarella on tomato sauce',            price: 429, img: 'https://images.unsplash.com/photo-1571407970349-bc81e7e96d47?w=400&h=300&fit=crop&auto=format' },
  { category: 'Pizza', name: 'JM Special',       desc: 'House blend sauce, triple mozzarella, pepperoni, olives & fresh basil — our signature pie',    price: 389, img: 'https://images.unsplash.com/photo-1574071318508-1cdbab80d002?w=400&h=300&fit=crop&auto=format' },
  { category: 'Pizza', name: 'Veggie Garden',    desc: 'Bell peppers, mushrooms, red onions, cherry tomatoes, black olives & mozzarella on pesto',     price: 319, img: 'https://images.unsplash.com/photo-1511689660979-10d2b1aada49?w=400&h=300&fit=crop&auto=format' },
  { category: 'Pizza', name: 'Truffle Royale',   desc: 'Black truffle oil, wild mushrooms, arugula, shaved parmesan & mozzarella on cream base',      price: 469, img: 'https://images.unsplash.com/photo-1604917877934-07d8d248d396?w=400&h=300&fit=crop&auto=format' },
  { category: 'Pizza', name: 'Classic Margherita', desc: 'Italian tomatoes, fresh mozzarella, basil and extra virgin olive oil',                       price: 329, img: 'https://images.unsplash.com/photo-1579751626657-72bc17010498?w=400&h=300&fit=crop&auto=format' },
  { category: 'Pizza', name: 'Bacon Cheeseburger', desc: 'Seasoned beef, smoky bacon, cheddar, mozzarella, onions and burger sauce',                    price: 419, img: 'https://images.unsplash.com/photo-1579751626657-72bc17010498?w=400&h=300&fit=crop&auto=format' },
  { category: 'Pizza', name: 'Garlic Shrimp',      desc: 'Garlic butter shrimp, roasted peppers, mozzarella and a touch of chili',                     price: 449, img: 'https://images.unsplash.com/photo-1682979041136-80601d43700d?w=400&h=300&fit=crop&auto=format' },
  { category: 'Pizza', name: 'Prosciutto & Arugula', desc: 'Prosciutto, fresh arugula, shaved parmesan and balsamic glaze',                            price: 459, img: 'https://images.unsplash.com/photo-1762922425226-9411194abb68?w=400&h=300&fit=crop&auto=format' },
]

const COMBO_ITEMS = [
  { category: 'Combo', name: 'Hawaiian Slice + Coke', desc: 'One hot Hawaiian pizza slice paired with an ice-cold Coke', price: 119, img: PIZZA_ITEMS[0].img, drinkImg: cokeImage },
  { category: 'Combo', name: 'Pepperoni Slice + Iced Tea', desc: 'One loaded pepperoni pizza slice with refreshing house iced tea', price: 129, img: PIZZA_ITEMS[1].img, drinkImg: icedTeaImage },
  { category: 'Combo', name: 'Veggie Slice + Water', desc: 'One fresh Veggie Garden pizza slice with chilled bottled water', price: 99, img: PIZZA_ITEMS[5].img, drinkImg: waterImage },
]

const DRINK_ITEMS = [
  { category: 'Drink', name: 'Water', desc: 'Chilled Wilkins purified water', price: 20, img: waterImage },
  { category: 'Drink', name: 'Iced Tea', desc: 'Refreshing house iced tea with lemon', price: 40, img: icedTeaImage },
  { category: 'Drink', name: 'Coke', desc: 'Classic Coca-Cola served ice-cold', price: 45, img: cokeImage },
  { category: 'Drink', name: 'Mountain Dew', desc: 'Bold citrus-flavored soda', price: 45, img: mountainDewImage },
  { category: 'Drink', name: 'Royal', desc: 'Sweet and bright orange soda', price: 45, img: royalImage },
  { category: 'Drink', name: 'Sprite', desc: 'Crisp lemon-lime soda', price: 45, img: spriteImage },
  { category: 'Drink', name: 'C2', desc: 'Apple-flavored green tea', price: 40, img: c2Image },
  { category: 'Drink', name: 'Lemon Tower', desc: 'Refreshing lemon drink tower for sharing', price: 150, img: lemonTowerImage },
  { category: 'Drink', name: 'Fine Red Wine', desc: 'A smooth Italian red with rich berry notes, served by the glass · guests 18+ only', price: 180, img: 'https://images.unsplash.com/photo-1553361371-9b22f78e8b1d?w=500&h=360&fit=crop&auto=format' },
]

const ORDER_ITEMS = [...PIZZA_ITEMS, ...COMBO_ITEMS, ...DRINK_ITEMS]

/* ─── Shared background ──────────────────────────────── */
const BG_STYLE: React.CSSProperties = {
  minHeight: '100vh',
  backgroundImage: `url('https://images.unsplash.com/photo-1513104890138-7c749659a591?w=1800&h=1200&fit=crop&auto=format')`,
  backgroundSize: 'cover',
  backgroundPosition: 'center',
  backgroundAttachment: 'fixed',
  position: 'relative',
}

function BgOverlay({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div style={BG_STYLE}>
      <div style={{ position: 'absolute', inset: 0, background: 'rgba(10,4,0,0.82)', zIndex: 0 }} />
      <div style={{ position: 'relative', zIndex: 1, ...style }}>{children}</div>
    </div>
  )
}

/* ─── Field ──────────────────────────────────────────── */
function Field({ label, value, onChange, type = 'text', placeholder }: {
  label: string; value: string; onChange: (v: string) => void; type?: string; placeholder?: string
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <label style={{ fontSize: 13, fontWeight: 700, color: 'var(--muted-foreground)', letterSpacing: 0.3 }}>{label}</label>
      <input
        type={type}
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        style={{ background: 'rgba(42,18,0,0.85)', border: '1px solid var(--border)', borderRadius: 8, padding: '12px 14px', color: 'var(--foreground)', fontSize: 15, outline: 'none', width: '100%', boxSizing: 'border-box' }}
        onFocus={e => (e.currentTarget.style.borderColor = 'var(--primary)')}
        onBlur={e => (e.currentTarget.style.borderColor = 'var(--border)')}
      />
    </div>
  )
}

/* ══════════════════════════════════════════════════════
   SLIDE 1 — Home
══════════════════════════════════════════════════════ */
function HomePage({ user, onNav, onLogout }: { user: User | null; onNav: (p: Page) => void; onLogout: () => void }) {
  return (
    <BgOverlay>
      {/* Nav */}
      <nav style={{ background: 'rgba(10,4,0,0.9)', borderBottom: '1px solid var(--border)', position: 'sticky', top: 0, zIndex: 50 }}
        className="flex items-center justify-between px-6 py-4">
        <div className="flex items-center gap-3">
          <span style={{ fontSize: 28 }}>🍕</span>
          <span style={{ fontFamily: 'Playfair Display, serif', fontSize: 22, fontWeight: 700, color: 'var(--accent)' }}>JM Pizza Store</span>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          {user ? (
            <>
              <span style={{ color: 'var(--muted-foreground)', fontSize: 14 }}>Hi, {user.name.split(' ')[0]}!</span>
              <button onClick={() => onNav('reserve')} style={{ background: 'var(--primary)', color: '#fff', borderRadius: 8, padding: '8px 18px', fontWeight: 700, fontSize: 14, border: 'none', cursor: 'pointer' }}>Reserve a Table</button>
              <button onClick={onLogout} style={{ background: 'transparent', color: 'var(--muted-foreground)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 14px', fontSize: 14, cursor: 'pointer' }}>Logout</button>
            </>
          ) : (
            <>
              <button onClick={() => onNav('auth')} style={{ background: 'transparent', color: 'var(--foreground)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 18px', fontSize: 14, cursor: 'pointer' }}>Login</button>
              <button onClick={() => onNav('auth')} style={{ background: 'var(--primary)', color: '#fff', borderRadius: 8, padding: '8px 18px', fontWeight: 700, fontSize: 14, border: 'none', cursor: 'pointer' }}>Register</button>
            </>
          )}
        </div>
      </nav>

      {/* Hero */}
      <section className="flex flex-col items-center justify-center text-center px-6" style={{ minHeight: 560, padding: '80px 24px' }}>
        <div style={{ color: 'var(--accent)', fontSize: 13, letterSpacing: 4, textTransform: 'uppercase', marginBottom: 16, fontWeight: 700 }}>Est. 2020 · Paling-Paling, Dalaguete, Cebu</div>
        <h1 style={{ fontFamily: 'Playfair Display, serif', fontSize: 'clamp(42px,7vw,76px)', lineHeight: 1.1, fontWeight: 700, marginBottom: 20, maxWidth: 700 }}>
          Authentic Italian<br /><span style={{ color: 'var(--primary)', fontStyle: 'italic' }}>Crafted with Love</span>
        </h1>
        <p style={{ color: 'var(--muted-foreground)', fontSize: 17, lineHeight: 1.7, marginBottom: 36, maxWidth: 560 }}>
          Hand-tossed dough, imported Italian tomatoes, and premium toppings — every pizza is a celebration at JM Pizza Store.
        </p>
        <div className="flex gap-4 justify-center flex-wrap">
          <button onClick={() => onNav(user ? 'reserve' : 'auth')}
            style={{ background: 'var(--primary)', color: '#fff', border: 'none', borderRadius: 10, padding: '14px 32px', fontSize: 16, fontWeight: 700, cursor: 'pointer' }}>
            Reserve a Table
          </button>
          <a href="#menu" style={{ background: 'rgba(255,255,255,0.08)', color: 'var(--foreground)', border: '1px solid var(--border)', borderRadius: 10, padding: '14px 32px', fontSize: 16, fontWeight: 600, cursor: 'pointer', textDecoration: 'none', display: 'inline-block' }}>
            View Menu
          </a>
        </div>
      </section>

      {/* Features strip */}
      <section style={{ background: 'rgba(20,8,0,0.85)', borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)' }}>
        <div className="flex justify-center flex-wrap" style={{ maxWidth: 900, margin: '0 auto' }}>
          {[['🔥','Wood-Fired Oven','Authentic Neapolitan style'],['🌿','Fresh Ingredients','Sourced locally every day'],['🍷','Fine Wines','Curated Italian selection'],['⭐','4.9 Rating','Over 2,000 happy guests']].map(([icon,title,sub]) => (
            <div key={title} className="flex flex-col items-center text-center" style={{ padding: '28px 40px', borderRight: '1px solid var(--border)' }}>
              <span style={{ fontSize: 28, marginBottom: 8 }}>{icon}</span>
              <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>{title}</div>
              <div style={{ fontSize: 13, color: 'var(--muted-foreground)' }}>{sub}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Menu */}
      <section id="menu" className="px-6 py-20" style={{ maxWidth: 1100, margin: '0 auto' }}>
        <div className="text-center" style={{ marginBottom: 52 }}>
          <div style={{ color: 'var(--accent)', fontSize: 12, letterSpacing: 4, textTransform: 'uppercase', marginBottom: 10, fontWeight: 700 }}>Our Specialties</div>
          <h2 style={{ fontFamily: 'Playfair Display, serif', fontSize: 40, fontWeight: 700 }}>Signature Pizzas</h2>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(240px,1fr))', gap: 24 }}>
          {PIZZA_ITEMS.map(item => (
            <div key={item.name} style={{ background: 'rgba(30,12,0,0.85)', border: '1px solid var(--border)', borderRadius: 14, overflow: 'hidden', transition: 'transform .2s' }}
              onMouseEnter={e => (e.currentTarget.style.transform = 'translateY(-4px)')}
              onMouseLeave={e => (e.currentTarget.style.transform = 'translateY(0)')}>
              <img src={item.img} alt={item.name} style={{ width: '100%', height: 170, objectFit: 'cover' }} />
              <div style={{ padding: '18px 20px 22px' }}>
                <div className="flex items-start justify-between gap-2" style={{ marginBottom: 8 }}>
                  <h3 style={{ fontFamily: 'Playfair Display, serif', fontSize: 18, fontWeight: 700, margin: 0 }}>{item.name}</h3>
                  <span style={{ color: 'var(--accent)', fontWeight: 800, fontSize: 16, whiteSpace: 'nowrap' }}>{formatPrice(item.price)}</span>
                </div>
                <p style={{ color: 'var(--muted-foreground)', fontSize: 13, lineHeight: 1.6, margin: 0 }}>{item.desc}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="combo-promo">
          <div className="combo-promo__eyebrow">JM PIZZA STORE PRESENTS</div>
          <h2 className="combo-promo__title">Slice &amp; Sip</h2>
          <p className="combo-promo__intro">Grab a freshly baked pizza slice with a refreshing drink for one delicious price.</p>

          <div className="combo-promo__grid">
            {COMBO_ITEMS.map(item => (
              <article key={item.name} className="combo-card">
                <div className="combo-card__label">PIZZA SLICE COMBO</div>
                <div className="combo-card__visual">
                  <div className="combo-card__plate">
                    <img src={item.img} alt={`${item.name} pizza slice`} className="combo-card__pizza" />
                  </div>
                  <img src={item.drinkImg} alt={`${item.name} included drink`} className="combo-card__drink" />
                  <div className="combo-card__plus">+</div>
                </div>
                <div className="combo-card__copy">
                  <h3>{item.name}</h3>
                  <p>{item.desc}</p>
                </div>
                <div className="combo-card__price">
                  <span>ONLY</span>
                  <strong>{formatPrice(item.price)}</strong>
                  <small>SLICE + DRINK</small>
                </div>
              </article>
            ))}
          </div>

          <div className="combo-promo__footer">
            <span>Available daily while supplies last</span>
            <button onClick={() => onNav(user ? 'reserve' : 'auth')}>Pre-order a Combo</button>
          </div>
        </div>

        <div className="text-center" style={{ marginTop: 72, marginBottom: 32 }}>
          <div style={{ color: 'var(--accent)', fontSize: 12, letterSpacing: 4, textTransform: 'uppercase', marginBottom: 10, fontWeight: 700 }}>Refreshing & Refined</div>
          <h2 style={{ fontFamily: 'Playfair Display, serif', fontSize: 34, fontWeight: 700 }}>Drinks Available at JM Pizza Store</h2>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(220px,1fr))', gap: 20 }}>
          {DRINK_ITEMS.map(item => (
            <div key={item.name} style={{ background: 'rgba(30,12,0,0.85)', border: '1px solid var(--border)', borderRadius: 14, overflow: 'hidden' }}>
              <img src={item.img} alt={item.name} style={{ width: '100%', height: 130, objectFit: 'cover' }} />
              <div style={{ padding: '16px 18px 18px' }}>
                <div className="flex items-start justify-between gap-2">
                  <h3 style={{ fontFamily: 'Playfair Display, serif', fontSize: 17, fontWeight: 700, margin: 0 }}>{item.name}</h3>
                  <span style={{ color: 'var(--accent)', fontWeight: 800, whiteSpace: 'nowrap' }}>{formatPrice(item.price)}</span>
                </div>
                <p style={{ color: 'var(--muted-foreground)', fontSize: 12, lineHeight: 1.5, margin: '7px 0 0' }}>{item.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section style={{ background: 'rgba(160,30,20,0.9)', padding: '64px 24px', textAlign: 'center', borderTop: '1px solid rgba(255,255,255,0.1)' }}>
        <h2 style={{ fontFamily: 'Playfair Display, serif', fontSize: 38, fontWeight: 700, color: '#fff', marginBottom: 16 }}>Ready for an Unforgettable Dinner?</h2>
        <p style={{ color: 'rgba(255,255,255,0.82)', fontSize: 16, marginBottom: 32 }}>Reserve your table now and let us take care of the rest.</p>
        <button onClick={() => onNav(user ? 'reserve' : 'auth')}
          style={{ background: '#fff', color: 'var(--primary)', border: 'none', borderRadius: 10, padding: '14px 36px', fontSize: 16, fontWeight: 800, cursor: 'pointer' }}>
          Book a Table
        </button>
      </section>

      {/* Footer */}
      <footer style={{ background: 'rgba(5,2,0,0.95)', borderTop: '1px solid var(--border)', padding: '32px 24px', textAlign: 'center' }}>
        <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 20, color: 'var(--accent)', marginBottom: 8, fontWeight: 700 }}>🍕 JM Pizza Store</div>
        <div style={{ color: 'var(--muted-foreground)', fontSize: 13 }}>Paling-Paling, Dalaguete, Cebu · 09777832117 · Open Daily 11:00 AM–10:00 PM</div>
        <div style={{ color: 'var(--muted-foreground)', fontSize: 12, marginTop: 16 }}>
          © 2024 JM Pizza Store. All rights reserved.{' '}
          <button onClick={() => onNav('admin')} style={{ background: 'none', border: 'none', color: 'var(--accent)', fontSize: 12, fontWeight: 800, cursor: 'pointer', padding: 0, textDecoration: 'underline' }}>Staff Admin Login</button>
        </div>
      </footer>
    </BgOverlay>
  )
}

/* ══════════════════════════════════════════════════════
   SLIDE 2 — Auth (Login / Register)
══════════════════════════════════════════════════════ */
const CODE_RESEND_SECONDS = 30
const ADMIN_EMAIL = 'jeemrevalde6@gmail.com'

function AuthPage({ onLogin, onAdmin, onBack }: { onLogin: (u: User) => void; onAdmin: () => void; onBack: () => void }) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login')
  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '' })
  const [pendingUser, setPendingUser] = useState<User | null>(null)
  const [verificationPurpose, setVerificationPurpose] = useState<'email-verification' | 'password-reset'>('email-verification')
  const [resetCodeVerified, setResetCodeVerified] = useState(false)
  const [resetPassword, setResetPassword] = useState({ password: '', confirm: '' })
  const [verificationCode, setVerificationCode] = useState('')
  const [emailJsCode, setEmailJsCode] = useState('')
  const [emailJsCodeExpiresAt, setEmailJsCodeExpiresAt] = useState(0)
  const [resendCountdown, setResendCountdown] = useState(0)
  const [verificationError, setVerificationError] = useState('')
  const [verificationMessage, setVerificationMessage] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [error, setError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')

  const setField = (k: keyof typeof form, v: string) => {
    setForm(f => ({ ...f, [k]: v }))
    setError('')
    setSuccessMessage('')
  }

  const startVerification = (
    user: User,
    message: string,
    purpose: 'email-verification' | 'password-reset' = 'email-verification',
  ) => {
    setPendingUser(user)
    setVerificationPurpose(purpose)
    setResetCodeVerified(false)
    setResendCountdown(CODE_RESEND_SECONDS)
    setVerificationCode('')
    setVerificationError('')
    setVerificationMessage(message)
  }

  const startEmailJsVerification = async (user: User, message = 'A verification code was sent to your email.') => {
    const code = generateVerificationCode()
    await sendEmailJsVerification(user, code)
    setEmailJsCode(code)
    setEmailJsCodeExpiresAt(Date.now() + EMAIL_CODE_EXPIRY_MS)
    startVerification(user, message)
  }

  useEffect(() => {
    if (!pendingUser || resendCountdown <= 0) return
    const timer = window.setInterval(() => {
      setResendCountdown(seconds => seconds > 0 ? seconds - 1 : 0)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [pendingUser, resendCountdown])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSending) return
    const normalizedEmail = form.email.trim().toLowerCase()
    setError('')

    if (mode === 'forgot') {
      if (!normalizedEmail) { setError('Enter the email address used to register your account.'); return }
      setIsSending(true)
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(normalizedEmail)
      setIsSending(false)
      if (resetError) { setError(friendlyAuthError(resetError)); return }
      startVerification(
        { name: '', email: normalizedEmail },
        'If this email is registered, a password reset code was sent to it.',
        'password-reset',
      )
      return
    }

    if (mode === 'register') {
      const name = form.name.trim()
      if (!name || !normalizedEmail || !form.password) { setError('Please fill in all fields.'); return }
      if (form.password.length < 8) { setError('Password must be at least 8 characters.'); return }
      if (form.password !== form.confirm) { setError('Passwords do not match.'); return }
      setIsSending(true)
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: normalizedEmail,
        password: form.password,
        options: { data: { name } },
      })
      setIsSending(false)
      if (signUpError) {
        setError(signUpError.message.toLowerCase().includes('already') ? 'Email already registered.' : friendlyAuthError(signUpError))
        return
      }
      // Supabase returns a user with no identities when the email is already registered
      if (data.user && data.user.identities && data.user.identities.length === 0) {
        setError('Email already registered.')
        return
      }
      // If "Confirm email" is turned off in Supabase, the user is signed in right away
      if (data.session) {
        const verifiedUser = { name, email: normalizedEmail }
        setIsSending(true)
        try {
          await startEmailJsVerification(verifiedUser)
          await supabase.auth.signOut()
        } catch (sendError) {
          console.error('EmailJS verification email failed:', sendError)
          await supabase.auth.signOut()
          setError('Your account was created, but the verification email could not be sent. Please try signing in to resend it.')
        } finally {
          setIsSending(false)
        }
        return
      }
      startVerification({ name, email: normalizedEmail }, 'Code sent to your email.')
      return
    }

    // login
    if (!normalizedEmail || !form.password) { setError('Enter your email and password.'); return }
    setIsSending(true)
    const { data, error: signInError } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password: form.password,
    })
    if (signInError) {
      if (signInError.code === 'email_not_confirmed' || signInError.message.toLowerCase().includes('not confirmed')) {
        const { error: resendError } = await supabase.auth.resend({ type: 'signup', email: normalizedEmail })
        setIsSending(false)
        if (resendError) { setError(friendlyAuthError(resendError)); return }
        startVerification({ name: '', email: normalizedEmail }, 'Verify your email before signing in. A new code has been sent.')
        return
      }
      setIsSending(false)
      setError(signInError.status === 429 ? friendlyAuthError(signInError) : 'Invalid email or password.')
      return
    }
    setIsSending(false)
    onLogin(toUser(data.user))
  }

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!pendingUser || isSending) return
    if (verificationCode.length !== 6) {
      setVerificationError('Enter the complete 6-digit verification code.')
      return
    }
    if (emailJsCode) {
      if (Date.now() > emailJsCodeExpiresAt) {
        setVerificationError('This code has expired. Select Resend Code to get a new one.')
        return
      }
      if (verificationCode !== emailJsCode) {
        setVerificationError('The verification code is incorrect. Please try again.')
        return
      }
      setIsSending(true)
      const { data, error: signInError } = await supabase.auth.signInWithPassword({
        email: pendingUser.email,
        password: form.password,
      })
      setIsSending(false)
      if (signInError || !data.user) {
        setVerificationError('The code was accepted, but sign-in failed. Return to sign in and use your new account.')
        return
      }
      const verifiedUser = toUser(data.user)
      setEmailJsCode('')
      setEmailJsCodeExpiresAt(0)
      void sendWelcomeEmail(verifiedUser)
      onLogin(verifiedUser)
      return
    }
    setIsSending(true)
    const { data, error: otpError } = await supabase.auth.verifyOtp({
      email: pendingUser.email,
      token: verificationCode,
      type: verificationPurpose === 'password-reset' ? 'recovery' : 'signup',
    })
    setIsSending(false)
    if (otpError || !data.user) {
      setVerificationError('The code is incorrect or has expired. Select Resend Code to get a new one.')
      return
    }
    if (verificationPurpose === 'password-reset') {
      setVerificationCode('')
      setVerificationError('')
      setVerificationMessage('')
      setResetCodeVerified(true)
      return
    }
    onLogin(toUser(data.user))
  }

  const handleResendCode = async () => {
    if (!pendingUser || resendCountdown > 0 || isSending) return
    setIsSending(true)
    if (emailJsCode) {
      try {
        const code = generateVerificationCode()
        await sendEmailJsVerification(pendingUser, code)
        setEmailJsCode(code)
        setEmailJsCodeExpiresAt(Date.now() + EMAIL_CODE_EXPIRY_MS)
        setResendCountdown(CODE_RESEND_SECONDS)
        setVerificationCode('')
        setVerificationError('')
        setVerificationMessage('A new verification code was sent to your email.')
      } catch (sendError) {
        console.error('EmailJS verification email failed:', sendError)
        setVerificationError('Could not send a new code. Please try again.')
      } finally {
        setIsSending(false)
      }
      return
    }
    const { error: resendError } = verificationPurpose === 'password-reset'
      ? await supabase.auth.resetPasswordForEmail(pendingUser.email)
      : await supabase.auth.resend({ type: 'signup', email: pendingUser.email })
    setIsSending(false)
    if (resendError) { setVerificationError(friendlyAuthError(resendError)); return }
    setResendCountdown(CODE_RESEND_SECONDS)
    setVerificationCode('')
    setVerificationError('')
    setVerificationMessage(
      verificationPurpose === 'password-reset' ? 'A new password reset code was sent to your email.' : 'A new code was sent to your email.',
    )
  }

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!pendingUser || !resetCodeVerified || isSending) return
    if (resetPassword.password.length < 8) {
      setVerificationError('Your new password must be at least 8 characters.')
      return
    }
    if (resetPassword.password !== resetPassword.confirm) {
      setVerificationError('New passwords do not match.')
      return
    }
    setIsSending(true)
    const { error: updateError } = await supabase.auth.updateUser({ password: resetPassword.password })
    if (updateError) {
      setIsSending(false)
      setVerificationError(updateError.message || friendlyAuthError(updateError))
      return
    }
    await supabase.auth.signOut()
    setIsSending(false)
    const resetEmail = pendingUser.email
    setPendingUser(null)
    setResetCodeVerified(false)
    setResetPassword({ password: '', confirm: '' })
    setVerificationError('')
    setMode('login')
    setForm({ name: '', email: resetEmail, password: '', confirm: '' })
    setSuccessMessage('Password updated successfully. You can now sign in with your new password.')
  }

  const returnToSignIn = () => {
    const email = pendingUser?.email || form.email
    if (resetCodeVerified || emailJsCode) void supabase.auth.signOut()
    setPendingUser(null)
    setVerificationCode('')
    setEmailJsCode('')
    setEmailJsCodeExpiresAt(0)
    setVerificationError('')
    setVerificationMessage('')
    setResetCodeVerified(false)
    setResetPassword({ password: '', confirm: '' })
    setMode('login')
    setForm({ name: '', email, password: '', confirm: '' })
  }

  const switchMode = (m: 'login' | 'register' | 'forgot') => {
    setMode(m)
    setError('')
    setSuccessMessage('')
    setForm({ name: '', email: m === 'forgot' ? form.email : '', password: '', confirm: '' })
  }

  return (
    <BgOverlay style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
      <div className="flex flex-1" style={{ minHeight: '100vh' }}>
        {/* Left panel */}
        <div className="hidden md:flex flex-col justify-center items-center" style={{ width: '45%', background: 'rgba(10,4,0,0.7)', borderRight: '1px solid var(--border)', padding: 48 }}>
          <img src="https://images.unsplash.com/photo-1571997478779-2adcbbe9ab2f?w=600&h=500&fit=crop&auto=format" alt="Pizza"
            style={{ width: '100%', maxWidth: 380, borderRadius: 16, marginBottom: 36, objectFit: 'cover', maxHeight: 300 }} />
          <h2 style={{ fontFamily: 'Playfair Display, serif', fontSize: 28, fontWeight: 700, textAlign: 'center', marginBottom: 12 }}>
            Welcome to<br /><span style={{ color: 'var(--accent)' }}>JM Pizza Store</span>
          </h2>
          <p style={{ color: 'var(--muted-foreground)', textAlign: 'center', fontSize: 15, lineHeight: 1.7 }}>
            Sign in to reserve a table, track your bookings, and enjoy exclusive member offers.
          </p>
        </div>

        {/* Right panel */}
        <div className="flex flex-col justify-center items-center flex-1 px-6 py-16">
          <div style={{ width: '100%', maxWidth: 420 }}>
            <button onClick={onBack} style={{ background: 'none', border: 'none', color: 'var(--muted-foreground)', cursor: 'pointer', fontSize: 14, marginBottom: 28, padding: 0 }}>← Back to Home</button>

            {pendingUser ? (
              <div style={{ background: 'rgba(20,8,0,0.88)', border: '1px solid var(--border)', borderRadius: 16, padding: '38px 32px', textAlign: 'center' }}>
                <div style={{ width: 70, height: 70, borderRadius: '50%', background: 'rgba(232,168,56,0.12)', border: '1px solid var(--accent)', color: 'var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'Playfair Display, serif', fontSize: 30, fontWeight: 700, margin: '0 auto 22px' }}>@</div>
                {verificationPurpose === 'password-reset' && resetCodeVerified ? (
                  <>
                    <div style={{ color: 'var(--accent)', fontSize: 12, fontWeight: 800, letterSpacing: 3, textTransform: 'uppercase', marginBottom: 10 }}>Password Recovery</div>
                    <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 30, fontWeight: 700, marginBottom: 12 }}>Create New Password</div>
                    <p style={{ color: 'var(--muted-foreground)', fontSize: 14, lineHeight: 1.6, margin: '0 0 22px' }}>
                      The email code was verified. Choose a new password for <strong style={{ color: 'var(--foreground)' }}>{pendingUser.email}</strong>.
                    </p>
                    <form onSubmit={handleResetPassword} style={{ display: 'flex', flexDirection: 'column', gap: 16, textAlign: 'left' }}>
                      <Field label="New Password" type="password" value={resetPassword.password} onChange={value => { setResetPassword(current => ({ ...current, password: value })); setVerificationError('') }} placeholder="At least 8 characters" />
                      <Field label="Confirm New Password" type="password" value={resetPassword.confirm} onChange={value => { setResetPassword(current => ({ ...current, confirm: value })); setVerificationError('') }} placeholder="Repeat your new password" />
                      {verificationError && <div style={{ background: 'rgba(192,57,43,0.2)', border: '1px solid rgba(192,57,43,0.5)', borderRadius: 8, padding: '10px 12px', color: '#ff6b5b', fontSize: 13 }}>{verificationError}</div>}
                      <button type="submit" style={{ width: '100%', background: 'var(--primary)', color: '#fff', border: 'none', borderRadius: 10, padding: '14px', fontSize: 16, fontWeight: 700, cursor: 'pointer' }}>
                        Update Password
                      </button>
                    </form>
                  </>
                ) : (
                  <>
                    <div style={{ color: 'var(--accent)', fontSize: 12, fontWeight: 800, letterSpacing: 3, textTransform: 'uppercase', marginBottom: 10 }}>
                      {verificationPurpose === 'password-reset' ? 'Password Recovery' : 'Email Verification'}
                    </div>
                    <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 30, fontWeight: 700, marginBottom: 12 }}>Enter Your Code</div>
                    <p style={{ color: 'var(--muted-foreground)', fontSize: 15, lineHeight: 1.7, margin: '0 0 8px' }}>
                      Enter the 6-digit code sent to:
                    </p>
                    <div style={{ color: 'var(--foreground)', fontWeight: 800, fontSize: 16, overflowWrap: 'anywhere', marginBottom: 18 }}>{pendingUser.email}</div>
                    {verificationMessage && <div style={{ background: 'rgba(232,168,56,0.1)', border: '1px solid rgba(232,168,56,0.35)', borderRadius: 8, padding: '10px 12px', color: 'var(--accent)', fontSize: 13, marginBottom: 18 }}>{verificationMessage}</div>}
                    <form onSubmit={handleVerifyCode}>
                      <input
                        aria-label="6-digit verification code"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={verificationCode}
                        onChange={e => {
                          setVerificationCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                          setVerificationError('')
                        }}
                        placeholder="000000"
                        autoFocus
                        style={{ width: '100%', background: 'rgba(42,18,0,0.85)', border: `1px solid ${verificationError ? '#ff6b5b' : 'var(--border)'}`, borderRadius: 10, padding: '14px', color: 'var(--foreground)', fontSize: 26, fontWeight: 800, letterSpacing: 12, textAlign: 'center', outline: 'none', marginBottom: 12 }}
                      />
                      {verificationError && <div style={{ background: 'rgba(192,57,43,0.2)', border: '1px solid rgba(192,57,43,0.5)', borderRadius: 8, padding: '10px 12px', color: '#ff6b5b', fontSize: 13, marginBottom: 14 }}>{verificationError}</div>}
                      <button type="submit" style={{ width: '100%', background: 'var(--primary)', color: '#fff', border: 'none', borderRadius: 10, padding: '14px', fontSize: 16, fontWeight: 700, cursor: 'pointer' }}>
                        {verificationPurpose === 'password-reset' ? 'Verify Reset Code' : 'Verify Email'}
                      </button>
                    </form>
                    <div style={{ marginTop: 18, color: 'var(--muted-foreground)', fontSize: 13 }}>
                      Didn't receive it?{' '}
                      <button
                        onClick={handleResendCode}
                        disabled={resendCountdown > 0 || isSending}
                        style={{ background: 'none', border: 'none', color: resendCountdown > 0 || isSending ? 'var(--muted-foreground)' : 'var(--accent)', fontWeight: 800, cursor: resendCountdown > 0 || isSending ? 'not-allowed' : 'pointer', padding: 0 }}
                      >
                        {isSending ? 'Sending…' : resendCountdown > 0 ? `Resend in ${resendCountdown}s` : 'Resend Code'}
                      </button>
                    </div>
                  </>
                )}
                <button
                  onClick={returnToSignIn}
                  style={{ background: 'none', border: 'none', color: 'var(--muted-foreground)', cursor: 'pointer', fontSize: 13, marginTop: 18 }}
                >
                  Back to sign in
                </button>
              </div>
            ) : (
              <>
                <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 32, fontWeight: 700, marginBottom: 8 }}>
                  {mode === 'login' ? 'Sign In' : mode === 'register' ? 'Create Account' : 'Forgot Password?'}
                </div>
                <div style={{ color: 'var(--muted-foreground)', fontSize: 14, marginBottom: 32 }}>
                  {mode === 'login'
                    ? 'Welcome back! Please enter your details.'
                    : mode === 'register'
                      ? 'Join us and start booking your pizza nights.'
                      : 'Enter your registered email and we will send you a verification code.'}
                </div>

                {/* Toggle */}
                {mode !== 'forgot' && (
                  <div style={{ display: 'flex', background: 'rgba(30,12,0,0.8)', borderRadius: 10, padding: 4, marginBottom: 28, border: '1px solid var(--border)' }}>
                    {(['login', 'register'] as const).map(m => (
                      <button key={m} onClick={() => switchMode(m)}
                        style={{ flex: 1, padding: '10px', borderRadius: 8, border: 'none', cursor: 'pointer', fontWeight: 700, fontSize: 14,
                          background: mode === m ? 'var(--primary)' : 'transparent',
                          color: mode === m ? '#fff' : 'var(--muted-foreground)' }}>
                        {m === 'login' ? 'Login' : 'Register'}
                      </button>
                    ))}
                  </div>
                )}

                <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  {mode === 'register' && <Field label="Full Name" value={form.name} onChange={v => setField('name', v)} placeholder="Juan dela Cruz" />}
                  <Field label="Email Address" type="email" value={form.email} onChange={v => setField('email', v)} placeholder="juan@email.com" />
                  {mode !== 'forgot' && <Field label="Password" type="password" value={form.password} onChange={v => setField('password', v)} placeholder="••••••••" />}
                  {mode === 'register' && <Field label="Confirm Password" type="password" value={form.confirm} onChange={v => setField('confirm', v)} placeholder="••••••••" />}
                  {mode === 'login' && (
                    <button type="button" onClick={() => switchMode('forgot')} style={{ alignSelf: 'flex-end', marginTop: -7, padding: 0, background: 'none', border: 'none', color: 'var(--accent)', fontSize: 13, fontWeight: 800, cursor: 'pointer' }}>
                      Forgot password?
                    </button>
                  )}

                  {successMessage && <div style={{ background: 'rgba(46,125,50,0.2)', border: '1px solid rgba(100,190,105,0.5)', borderRadius: 8, padding: '10px 14px', color: '#9de2a0', fontSize: 13 }}>{successMessage}</div>}
                  {error && <div style={{ background: 'rgba(192,57,43,0.2)', border: '1px solid rgba(192,57,43,0.5)', borderRadius: 8, padding: '10px 14px', color: '#ff6b5b', fontSize: 13 }}>{error}</div>}

                  <button type="submit"
                    disabled={isSending}
                    style={{ background: 'var(--primary)', color: '#fff', border: 'none', borderRadius: 10, padding: '14px', fontSize: 16, fontWeight: 700, cursor: isSending ? 'wait' : 'pointer', marginTop: 4, opacity: isSending ? 0.7 : 1 }}>
                    {isSending ? 'Sending code…' : mode === 'login' ? 'Sign In' : mode === 'register' ? 'Create Account' : 'Send Reset Code'}
                  </button>
                </form>

                <div style={{ textAlign: 'center', marginTop: 24, color: 'var(--muted-foreground)', fontSize: 14 }}>
                  {mode === 'login' ? "Don't have an account? " : mode === 'register' ? 'Already have an account? ' : 'Remember your password? '}
                  <button onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
                    style={{ background: 'none', border: 'none', color: 'var(--accent)', fontWeight: 700, cursor: 'pointer', fontSize: 14 }}>
                    {mode === 'login' ? 'Register now' : 'Sign in'}
                  </button>
                </div>
                <div style={{ borderTop: '1px solid var(--border)', marginTop: 26, paddingTop: 20, textAlign: 'center' }}>
                  <button
                    onClick={onAdmin}
                    style={{ background: 'none', border: 'none', color: 'var(--accent)', fontSize: 13, fontWeight: 800, cursor: 'pointer', textDecoration: 'underline' }}
                  >
                    Staff Admin Login
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </BgOverlay>
  )
}

/* ══════════════════════════════════════════════════════
   SLIDE 3 — Reservation
══════════════════════════════════════════════════════ */
function ReservePage({ user, reservations, onReserve, onBack }: { user: User; reservations: Reservation[]; onReserve: (r: Reservation) => Promise<boolean>; onBack: () => void }) {
  const [form, setForm] = useState({ phone: '', date: '', time: '', guests: '2', note: '' })
  const [quantities, setQuantities] = useState<Record<string, number>>({})
  const [submitted, setSubmitted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const myBookings = reservations.filter(r => r.email === user.email)
  const setField = (k: string, v: string) => { setForm(f => ({ ...f, [k]: v })); setError('') }
  const selectedOrder = ORDER_ITEMS
    .filter(item => (quantities[item.name] || 0) > 0)
    .map(item => ({ name: item.name, quantity: quantities[item.name], unitPrice: item.price }))
  const orderTotal = selectedOrder.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0)
  const itemCount = selectedOrder.reduce((sum, item) => sum + item.quantity, 0)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (saving) return
    if (!form.phone || !form.date || !form.time) { setError('Please fill in all required fields.'); return }
    const reservation = {
      id: 0, name: user.name, email: user.email,
      phone: form.phone, date: form.date, time: form.time,
      guests: Number(form.guests), note: form.note,
      order: selectedOrder, orderTotal,
      createdAt: '',
    }
    setSaving(true)
    const ok = await onReserve(reservation)
    setSaving(false)
    if (!ok) { setError('Could not save your reservation. Please try again.'); return }
    void sendReservationEmail(user, reservation)
    setSubmitted(true)
  }

  const selectStyle: React.CSSProperties = { background: 'rgba(42,18,0,0.85)', border: '1px solid var(--border)', borderRadius: 8, padding: '12px 14px', color: 'var(--foreground)', fontSize: 15, width: '100%' }

  return (
    <BgOverlay>
      <nav style={{ background: 'rgba(10,4,0,0.9)', borderBottom: '1px solid var(--border)', padding: '16px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontFamily: 'Playfair Display, serif', fontSize: 20, fontWeight: 700, color: 'var(--accent)' }}>🍕 JM Pizza Store</span>
        <button onClick={onBack} style={{ background: 'none', border: '1px solid var(--border)', color: 'var(--muted-foreground)', borderRadius: 8, padding: '8px 16px', fontSize: 14, cursor: 'pointer' }}>← Back to Home</button>
      </nav>

      <div style={{ maxWidth: 920, margin: '0 auto', padding: '48px 24px' }}>
        <div style={{ textAlign: 'center', marginBottom: 48 }}>
          <div style={{ color: 'var(--accent)', fontSize: 12, letterSpacing: 4, textTransform: 'uppercase', marginBottom: 10, fontWeight: 700 }}>Reservations</div>
          <h1 style={{ fontFamily: 'Playfair Display, serif', fontSize: 40, fontWeight: 700, marginBottom: 12 }}>Reserve Your Table</h1>
          <p style={{ color: 'var(--muted-foreground)', fontSize: 15 }}>Hello, <strong style={{ color: 'var(--foreground)' }}>{user.name}</strong>! Fill in the details below to secure your spot.</p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(340px,1fr))', gap: 32 }}>
          {/* Form card */}
          <div style={{ background: 'rgba(20,8,0,0.88)', border: '1px solid var(--border)', borderRadius: 16, padding: 32 }}>
            {submitted ? (
              <div style={{ textAlign: 'center', padding: '24px 0' }}>
                <div style={{ fontSize: 56, marginBottom: 16 }}>🎉</div>
                <h3 style={{ fontFamily: 'Playfair Display, serif', fontSize: 24, fontWeight: 700, marginBottom: 12 }}>Reservation Confirmed!</h3>
                <p style={{ color: 'var(--muted-foreground)', fontSize: 15, marginBottom: 24 }}>
                  Your table for <strong>{form.guests}</strong> guests on <strong>{form.date}</strong> at <strong>{to12hr(form.time)}</strong> is booked.
                </p>
                {itemCount > 0 && (
                  <div style={{ background: 'rgba(232,168,56,0.1)', border: '1px solid var(--accent)', borderRadius: 10, padding: 16, marginBottom: 24, textAlign: 'left' }}>
                    <div style={{ color: 'var(--accent)', fontWeight: 800, marginBottom: 6 }}>Pre-order: {itemCount} {itemCount === 1 ? 'item' : 'items'}</div>
                    <div style={{ color: 'var(--muted-foreground)', fontSize: 13, lineHeight: 1.6 }}>{orderSummary(selectedOrder)}</div>
                    <div style={{ fontWeight: 800, marginTop: 8 }}>Order total: {formatPrice(orderTotal)}</div>
                  </div>
                )}
                <button onClick={() => { setSubmitted(false); setForm({ phone: '', date: '', time: '', guests: '2', note: '' }); setQuantities({}) }}
                  style={{ background: 'var(--primary)', color: '#fff', border: 'none', borderRadius: 8, padding: '12px 24px', fontWeight: 700, cursor: 'pointer' }}>
                  Book Another
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                <h2 style={{ fontFamily: 'Playfair Display, serif', fontSize: 22, fontWeight: 700, margin: '0 0 4px' }}>Booking Details</h2>
                <Field label="Phone Number *" value={form.phone} onChange={v => setField('phone', v)} placeholder="09XX XXX XXXX" />
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <Field label="Date *" type="date" value={form.date} onChange={v => setField('date', v)} />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <label style={{ fontSize: 13, fontWeight: 700, color: 'var(--muted-foreground)' }}>Time *</label>
                    <select value={form.time} onChange={e => setField('time', e.target.value)} style={selectStyle}>
                      <option value="">Select time</option>
                      {TIME_SLOTS.map(t => <option key={t} value={t}>{to12hr(t)}</option>)}
                    </select>
                  </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <label style={{ fontSize: 13, fontWeight: 700, color: 'var(--muted-foreground)' }}>Number of Guests</label>
                  <select value={form.guests} onChange={e => setField('guests', e.target.value)} style={selectStyle}>
                    {[1,2,3,4,5,6,7,8,9,10].map(n => <option key={n} value={n}>{n} {n === 1 ? 'guest' : 'guests'}</option>)}
                  </select>
                </div>
                <div style={{ borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)', padding: '18px 0' }}>
                  <div className="flex items-end justify-between gap-3" style={{ marginBottom: 12 }}>
                    <div>
                      <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 18, fontWeight: 700 }}>Pre-order Food & Drinks</div>
                      <div style={{ color: 'var(--muted-foreground)', fontSize: 12, marginTop: 3 }}>Choose pizzas, slice combos, and drinks · ready with your reservation</div>
                    </div>
                    <div style={{ color: 'var(--accent)', fontWeight: 800, whiteSpace: 'nowrap' }}>{formatPrice(orderTotal)}</div>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {ORDER_ITEMS.map((item, index) => (
                      <div key={item.name}>
                        {(index === 0 || ORDER_ITEMS[index - 1].category !== item.category) && (
                          <div style={{ color: 'var(--muted-foreground)', fontSize: 11, fontWeight: 800, letterSpacing: 2, textTransform: 'uppercase', margin: index === 0 ? '4px 2px 8px' : '18px 2px 8px' }}>{item.category}s</div>
                        )}
                        <div className="flex items-center justify-between gap-3" style={{ background: 'rgba(42,18,0,0.5)', borderRadius: 8, padding: '8px' }}>
                          <div style={{ width: 58, height: 58, borderRadius: 7, overflow: 'hidden', flexShrink: 0, position: 'relative' }}>
                            <img src={item.img} alt={item.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                            {'drinkImg' in item && (
                              <img src={item.drinkImg} alt="" style={{ position: 'absolute', right: 2, bottom: 2, width: 23, height: 32, objectFit: 'contain', background: 'rgba(25,9,1,0.88)', border: '1px solid rgba(232,168,56,0.7)', borderRadius: 4, padding: 2 }} />
                            )}
                          </div>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontWeight: 700, fontSize: 13 }}>{item.name}</div>
                            <div style={{ color: 'var(--accent)', fontSize: 12 }}>{formatPrice(item.price)} each</div>
                          </div>
                          <select
                            aria-label={`${item.name} quantity`}
                            value={quantities[item.name] || 0}
                            onChange={e => setQuantities(current => ({ ...current, [item.name]: Number(e.target.value) }))}
                            style={{ ...selectStyle, width: 70, padding: '8px' }}
                          >
                            {[0,1,2,3,4,5,6,7,8,9,10].map(quantity => <option key={quantity} value={quantity}>{quantity}</option>)}
                          </select>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center justify-between" style={{ marginTop: 12, fontSize: 13 }}>
                    <span style={{ color: 'var(--muted-foreground)' }}>{itemCount} {itemCount === 1 ? 'item' : 'items'} selected</span>
                    <strong>Total: {formatPrice(orderTotal)}</strong>
                  </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <label style={{ fontSize: 13, fontWeight: 700, color: 'var(--muted-foreground)' }}>Special Requests (optional)</label>
                  <textarea value={form.note} onChange={e => setField('note', e.target.value)} placeholder="Allergies, occasion, seating preference…" rows={3}
                    style={{ ...selectStyle, resize: 'vertical' }}
                    onFocus={e => (e.currentTarget.style.borderColor = 'var(--primary)')}
                    onBlur={e => (e.currentTarget.style.borderColor = 'var(--border)')} />
                </div>
                {error && <div style={{ background: 'rgba(192,57,43,0.2)', border: '1px solid rgba(192,57,43,0.5)', borderRadius: 8, padding: '10px 14px', color: '#ff6b5b', fontSize: 13 }}>{error}</div>}
                <button type="submit" style={{ background: 'var(--primary)', color: '#fff', border: 'none', borderRadius: 10, padding: '14px', fontSize: 16, fontWeight: 700, cursor: 'pointer', marginTop: 4 }}>
                  Confirm Reservation
                </button>
              </form>
            )}
          </div>

          {/* My bookings */}
          <div>
            <h2 style={{ fontFamily: 'Playfair Display, serif', fontSize: 22, fontWeight: 700, marginBottom: 20 }}>My Bookings</h2>
            {myBookings.length === 0 ? (
              <div style={{ background: 'rgba(20,8,0,0.88)', border: '1px solid var(--border)', borderRadius: 12, padding: 32, textAlign: 'center', color: 'var(--muted-foreground)' }}>
                No reservations yet. Book your first table!
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {myBookings.map(r => (
                  <div key={r.id} style={{ background: 'rgba(20,8,0,0.88)', border: '1px solid var(--border)', borderRadius: 12, padding: '18px 20px' }}>
                    <div className="flex items-center justify-between" style={{ marginBottom: 8 }}>
                      <span style={{ fontWeight: 700 }}>{r.date} · {to12hr(r.time)}</span>
                      <span style={{ background: 'rgba(192,57,43,0.2)', color: '#ff6b5b', borderRadius: 20, padding: '3px 10px', fontSize: 12, fontWeight: 700 }}>Confirmed</span>
                    </div>
                    <div style={{ color: 'var(--muted-foreground)', fontSize: 13 }}>{r.guests} guests{r.note ? ` · "${r.note}"` : ''}</div>
                    {(r.order?.length || 0) > 0 && (
                      <div style={{ borderTop: '1px solid var(--border)', marginTop: 12, paddingTop: 10 }}>
                        <div style={{ color: 'var(--muted-foreground)', fontSize: 12, lineHeight: 1.5 }}>{orderSummary(r.order)}</div>
                        <div style={{ color: 'var(--accent)', fontWeight: 800, fontSize: 13, marginTop: 4 }}>Order total: {formatPrice(r.orderTotal || 0)}</div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </BgOverlay>
  )
}

/* ══════════════════════════════════════════════════════
   SLIDE 4 — Admin Panel
══════════════════════════════════════════════════════ */
type RegisteredUser = { id: string; name: string; email: string }

function AdminPage({ onBack }: { onBack: () => void }) {
  const [loggedIn, setLoggedIn] = useState(false)
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [registeredUsers, setRegisteredUsers] = useState<RegisteredUser[]>([])
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [adminDataError, setAdminDataError] = useState('')
  const [search, setSearch] = useState('')
  const [isLoggingIn, setIsLoggingIn] = useState(false)
  const [resetStep, setResetStep] = useState<'login' | 'code' | 'password'>('login')
  const [resetCode, setResetCode] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')

  const loadAdminData = async () => {
    setAdminDataError('')
    const [reservationRows, profileRows] = await Promise.all([
      supabase.from('reservations').select('*').order('created_at', { ascending: false }),
      supabase.from('profiles').select('id, name, email').order('created_at', { ascending: true }),
    ])
    if (reservationRows.error) throw reservationRows.error
    setReservations((reservationRows.data || []).map(fromRow))
    if (profileRows.error) {
      setRegisteredUsers([])
      setAdminDataError(`Reservations loaded, but registered users could not be loaded: ${profileRows.error.message}`)
    } else {
      setRegisteredUsers((profileRows.data || []) as RegisteredUser[])
    }
  }

  const isAdminUser = (sessionUser: { email?: string } | null | undefined) => {
    return sessionUser?.email?.trim().toLowerCase() === ADMIN_EMAIL
  }

  // Stay logged in as admin after a page refresh
  useEffect(() => {
    let active = true
    ;(async () => {
      const { data } = await supabase.auth.getSession()
      const sessionUser = data.session?.user
      if (sessionUser && isAdminUser(sessionUser)) {
        if (active) setLoggedIn(true)
        try {
          await loadAdminData()
        } catch (loadError) {
          console.error('Could not load admin data:', loadError)
          if (active) setAdminDataError(loadError instanceof Error ? loadError.message : String(loadError))
        }
      }
    })()
    return () => { active = false }
  }, [])

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setMessage('')
    setIsLoggingIn(true)
    const typedName = username.trim().toLowerCase()
    // Staff username shortcut: "Jmpizzastore" signs in as the admin account
    const email = typedName === 'jmpizzastore' ? ADMIN_EMAIL : typedName
    try {
      if (email !== ADMIN_EMAIL) {
        setError(`This email does not have admin access. Use ${ADMIN_EMAIL}.`)
        return
      }

      const { data, error: signInError } = await supabase.auth.signInWithPassword({ email, password })
      if (signInError || !data.user) {
        if (signInError?.message.toLowerCase().includes('invalid login credentials')) {
          const { data: created, error: createError } = await supabase.auth.signUp({
            email: ADMIN_EMAIL,
            password,
            options: { data: { name: 'Administrator' } },
          })
          if (createError) {
            setError(`${signInError.message} Account creation also failed: ${createError.message}`)
            return
          }
          if (created.user?.identities?.length === 0) {
            setError(signInError.message)
            return
          }
          if (!created.session) {
            setMessage(`The admin account was created. Check ${ADMIN_EMAIL} and confirm the email, then sign in.`)
            return
          }
          setLoggedIn(true)
          try {
            await loadAdminData()
          } catch (loadError) {
            setAdminDataError(loadError instanceof Error ? loadError.message : String(loadError))
          }
          return
        }
        setError(signInError?.message || 'Supabase did not return an admin account.')
        return
      }
      if (!isAdminUser(data.user)) {
        await supabase.auth.signOut()
        setError('This account does not have admin access.')
        return
      }
      setLoggedIn(true)
      try {
        await loadAdminData()
      } catch (loadError) {
        setAdminDataError(loadError instanceof Error ? loadError.message : String(loadError))
      }
    } catch (loginError) {
      console.error('Admin sign-in failed:', loginError)
      setError(loginError instanceof Error ? loginError.message : String(loginError))
    } finally {
      setIsLoggingIn(false)
    }
  }

  const requestAdminPasswordReset = async () => {
    setError('')
    setMessage('')
    setIsLoggingIn(true)
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(ADMIN_EMAIL)
    setIsLoggingIn(false)
    if (resetError) {
      setError(resetError.message)
      return
    }
    setResetStep('code')
    setMessage(`A password-reset code was sent to ${ADMIN_EMAIL}.`)
  }

  const verifyAdminResetCode = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setMessage('')
    setIsLoggingIn(true)
    const { error: verifyError } = await supabase.auth.verifyOtp({
      email: ADMIN_EMAIL,
      token: resetCode.trim(),
      type: 'recovery',
    })
    setIsLoggingIn(false)
    if (verifyError) {
      setError(verifyError.message)
      return
    }
    setResetStep('password')
    setMessage('Code accepted. Enter your new admin password.')
  }

  const updateAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setMessage('')
    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters.')
      return
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }
    setIsLoggingIn(true)
    const { error: updateError } = await supabase.auth.updateUser({ password: newPassword })
    if (updateError) {
      setIsLoggingIn(false)
      setError(updateError.message)
      return
    }
    await supabase.auth.signOut()
    setIsLoggingIn(false)
    setUsername(ADMIN_EMAIL)
    setPassword('')
    setResetCode('')
    setNewPassword('')
    setConfirmPassword('')
    setResetStep('login')
    setMessage('Admin password updated. Sign in with your new password.')
  }

  const handleLogout = async () => {
    await supabase.auth.signOut()
    setLoggedIn(false)
    setUsername('')
    setPassword('')
    setReservations([])
    setRegisteredUsers([])
    setAdminDataError('')
  }

  const removeReservation = async (id: number) => {
    const { error: deleteError } = await supabase.from('reservations').delete().eq('id', id)
    if (deleteError) { window.alert('Could not remove the reservation. Please try again.'); return }
    setReservations(prev => prev.filter(r => r.id !== id))
  }

  const removeRegisteredUser = async (id: string) => {
    const { error: rpcError } = await supabase.rpc('admin_delete_user', { target: id })
    if (rpcError) { window.alert('Could not remove this account. Please try again.'); return }
    setRegisteredUsers(prev => prev.filter(u => u.id !== id))
  }

  const filtered = reservations.filter(r =>
    r.name.toLowerCase().includes(search.toLowerCase()) ||
    r.email.toLowerCase().includes(search.toLowerCase()) ||
    r.date.includes(search) ||
    orderSummary(r.order).toLowerCase().includes(search.toLowerCase())
  )

  useEffect(() => {
    if (!loggedIn) return
    const reservationChannel = supabase
      .channel('admin-reservations')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reservations' }, () => {
        void loadAdminData().catch(loadError => {
          console.error('Could not refresh admin data:', loadError)
          setAdminDataError(loadError instanceof Error ? loadError.message : String(loadError))
        })
      })
      .subscribe()
    return () => { void supabase.removeChannel(reservationChannel) }
  }, [loggedIn])

  if (!loggedIn) {
    return (
      <BgOverlay style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', padding: 24 }}>
        <div style={{ width: '100%', maxWidth: 440 }}>
          <button onClick={onBack} style={{ background: 'none', border: 'none', color: 'var(--muted-foreground)', cursor: 'pointer', fontSize: 14, marginBottom: 28, padding: 0 }}>← Back to Home</button>
          <div style={{ background: 'rgba(15,6,0,0.92)', border: '1px solid var(--border)', borderRadius: 20, padding: '48px 40px' }}>
            <div style={{ textAlign: 'center', marginBottom: 32 }}>
              <div style={{ fontSize: 44, marginBottom: 14 }}>🔐</div>
              <h2 style={{ fontFamily: 'Playfair Display, serif', fontSize: 30, fontWeight: 700, marginBottom: 6 }}>Admin Access</h2>
              <p style={{ color: 'var(--muted-foreground)', fontSize: 14 }}>JM Pizza Store · Staff Portal</p>
            </div>
            <form
              onSubmit={resetStep === 'login' ? handleLogin : resetStep === 'code' ? verifyAdminResetCode : updateAdminPassword}
              style={{ display: 'flex', flexDirection: 'column', gap: 18 }}
            >
              {resetStep === 'login' ? (
                <>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <label style={{ fontSize: 13, fontWeight: 700, color: 'var(--muted-foreground)' }}>Admin Username or Email</label>
                    <input
                      type="text"
                      value={username}
                      onChange={e => { setUsername(e.target.value); setError(''); setMessage('') }}
                      placeholder="Jmpizzastore"
                      autoComplete="username"
                      style={{ background: 'rgba(42,18,0,0.85)', border: '1px solid var(--border)', borderRadius: 8, padding: '12px 14px', color: 'var(--foreground)', fontSize: 15, outline: 'none' }}
                      onFocus={e => (e.currentTarget.style.borderColor = 'var(--primary)')}
                      onBlur={e => (e.currentTarget.style.borderColor = 'var(--border)')}
                    />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <label style={{ fontSize: 13, fontWeight: 700, color: 'var(--muted-foreground)' }}>Password</label>
                    <input
                      type="password"
                      value={password}
                      onChange={e => { setPassword(e.target.value); setError(''); setMessage('') }}
                      placeholder="••••••••"
                      autoComplete="current-password"
                      style={{ background: 'rgba(42,18,0,0.85)', border: '1px solid var(--border)', borderRadius: 8, padding: '12px 14px', color: 'var(--foreground)', fontSize: 15, outline: 'none' }}
                      onFocus={e => (e.currentTarget.style.borderColor = 'var(--primary)')}
                      onBlur={e => (e.currentTarget.style.borderColor = 'var(--border)')}
                    />
                  </div>
                </>
              ) : resetStep === 'code' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <label style={{ fontSize: 13, fontWeight: 700, color: 'var(--muted-foreground)' }}>Password-reset code</label>
                  <input
                    value={resetCode}
                    onChange={e => { setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setError('') }}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    placeholder="000000"
                    style={{ background: 'rgba(42,18,0,0.85)', border: '1px solid var(--border)', borderRadius: 8, padding: '12px 14px', color: 'var(--foreground)', fontSize: 20, letterSpacing: 6, textAlign: 'center', outline: 'none' }}
                  />
                </div>
              ) : (
                <>
                  <Field label="New Admin Password" type="password" value={newPassword} onChange={value => { setNewPassword(value); setError('') }} placeholder="At least 8 characters" />
                  <Field label="Confirm New Password" type="password" value={confirmPassword} onChange={value => { setConfirmPassword(value); setError('') }} placeholder="Repeat the new password" />
                </>
              )}
              {message && (
                <div style={{ background: 'rgba(46,125,50,0.2)', border: '1px solid rgba(100,190,105,0.5)', borderRadius: 8, padding: '10px 14px', color: '#9de2a0', fontSize: 13 }}>
                  {message}
                </div>
              )}
              {error && (
                <div style={{ background: 'rgba(192,57,43,0.2)', border: '1px solid rgba(192,57,43,0.5)', borderRadius: 8, padding: '10px 14px', color: '#ff6b5b', fontSize: 13 }}>
                  {error}
                </div>
              )}
              <button type="submit"
                disabled={isLoggingIn}
                style={{ background: 'var(--primary)', color: '#fff', border: 'none', borderRadius: 10, padding: '14px', fontSize: 16, fontWeight: 700, cursor: isLoggingIn ? 'wait' : 'pointer', marginTop: 4, opacity: isLoggingIn ? 0.7 : 1 }}>
                {isLoggingIn ? 'Please wait…' : resetStep === 'login' ? 'Sign In as Admin' : resetStep === 'code' ? 'Verify Reset Code' : 'Save New Password'}
              </button>
              {resetStep === 'login' ? (
                <button type="button" onClick={requestAdminPasswordReset} disabled={isLoggingIn}
                  style={{ background: 'none', border: 'none', color: 'var(--accent)', fontSize: 13, fontWeight: 800, cursor: isLoggingIn ? 'wait' : 'pointer' }}>
                  Reset admin password
                </button>
              ) : (
                <button type="button" onClick={() => { setResetStep('login'); setError(''); setMessage(''); setResetCode('') }}
                  style={{ background: 'none', border: 'none', color: 'var(--muted-foreground)', fontSize: 13, cursor: 'pointer' }}>
                  Back to admin sign in
                </button>
              )}
            </form>
          </div>
        </div>
      </BgOverlay>
    )
  }

  return (
    <BgOverlay>
      <nav style={{ background: 'rgba(5,2,0,0.95)', borderBottom: '1px solid var(--border)', padding: '16px 28px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ fontFamily: 'Playfair Display, serif', fontSize: 20, fontWeight: 700, color: 'var(--accent)' }}>🍕 JM Pizza Store</span>
          <span style={{ background: 'rgba(192,57,43,0.25)', color: '#ff6b5b', borderRadius: 20, padding: '3px 12px', fontSize: 11, fontWeight: 700, letterSpacing: 1 }}>ADMIN</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ color: 'var(--muted-foreground)', fontSize: 13 }}>Logged in as <strong style={{ color: 'var(--foreground)' }}>Administrator</strong></span>
          <button onClick={handleLogout}
            style={{ background: 'none', border: '1px solid var(--border)', color: 'var(--muted-foreground)', borderRadius: 8, padding: '8px 14px', fontSize: 13, cursor: 'pointer' }}>
            Logout
          </button>
        </div>
      </nav>

      <div style={{ maxWidth: 1100, margin: '0 auto', padding: '40px 24px' }}>
        {adminDataError && (
          <div style={{ background: 'rgba(192,57,43,0.2)', border: '1px solid rgba(192,57,43,0.5)', borderRadius: 10, padding: '12px 16px', color: '#ff8b7d', fontSize: 13, marginBottom: 20 }}>
            Admin access is active, but some data could not be loaded: {adminDataError}
          </div>
        )}
        {/* Stats */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 18, marginBottom: 36 }}>
          {[
            { label: 'Registered Users',   value: registeredUsers.length, icon: '👤' },
            { label: 'Total Reservations', value: reservations.length, icon: '📋' },
            { label: "Today's Bookings",   value: reservations.filter(r => r.date === new Date().toISOString().slice(0,10)).length, icon: '📅' },
            { label: 'Total Guests',       value: reservations.reduce((s, r) => s + r.guests, 0), icon: '👥' },
            { label: 'Pre-order Sales',    value: formatPrice(reservations.reduce((s, r) => s + (r.orderTotal || 0), 0)), icon: '🧾' },
          ].map(s => (
            <div key={s.label} style={{ background: 'rgba(15,6,0,0.88)', border: '1px solid var(--border)', borderRadius: 12, padding: '22px 24px' }}>
              <div style={{ fontSize: 28, marginBottom: 8 }}>{s.icon}</div>
              <div style={{ fontSize: 30, fontWeight: 800, color: 'var(--accent)', fontFamily: 'Playfair Display, serif' }}>{s.value}</div>
              <div style={{ color: 'var(--muted-foreground)', fontSize: 13, marginTop: 4 }}>{s.label}</div>
            </div>
          ))}
        </div>

        {/* Table */}
        <div style={{ background: 'rgba(15,6,0,0.92)', border: '1px solid var(--border)', borderRadius: 16, overflow: 'hidden' }}>
          <div style={{ padding: '24px 28px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
            <h2 style={{ fontFamily: 'Playfair Display, serif', fontSize: 22, fontWeight: 700, margin: 0 }}>All Reservations</h2>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button
                onClick={() => {
                  void loadAdminData().catch(loadError => setAdminDataError(loadError instanceof Error ? loadError.message : String(loadError)))
                }}
                style={{ background: 'transparent', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 14px', color: 'var(--accent)', fontSize: 13, fontWeight: 800, cursor: 'pointer' }}
              >
                Refresh
              </button>
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by name, email, or date…"
                style={{ background: 'rgba(42,18,0,0.85)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 16px', color: 'var(--foreground)', fontSize: 14, width: 280, outline: 'none' }} />
            </div>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)', background: 'rgba(30,12,0,0.6)' }}>
                  {['#','Name','Email','Phone','Date','Time','Guests','Pre-order','Order Total','Note','Booked At','Action'].map(h => (
                    <th key={h} style={{ padding: '14px 18px', textAlign: 'left', color: 'var(--muted-foreground)', fontWeight: 700, fontSize: 12, letterSpacing: 0.5, whiteSpace: 'nowrap' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr><td colSpan={12} style={{ padding: 40, textAlign: 'center', color: 'var(--muted-foreground)' }}>No reservations found.</td></tr>
                ) : filtered.map((r, i) => (
                  <tr key={r.id} style={{ borderBottom: '1px solid var(--border)', background: i % 2 === 0 ? 'transparent' : 'rgba(255,255,255,0.02)' }}>
                    <td style={{ padding: '14px 18px', color: 'var(--muted-foreground)' }}>{i + 1}</td>
                    <td style={{ padding: '14px 18px', fontWeight: 700 }}>{r.name}</td>
                    <td style={{ padding: '14px 18px', color: 'var(--muted-foreground)' }}>{r.email}</td>
                    <td style={{ padding: '14px 18px', color: 'var(--muted-foreground)' }}>{r.phone}</td>
                    <td style={{ padding: '14px 18px', color: 'var(--accent)', fontWeight: 700 }}>{r.date}</td>
                    <td style={{ padding: '14px 18px', fontWeight: 600 }}>{to12hr(r.time)}</td>
                    <td style={{ padding: '14px 18px', textAlign: 'center' }}>{r.guests}</td>
                    <td style={{ padding: '14px 18px', color: 'var(--muted-foreground)', minWidth: 180 }}>{orderSummary(r.order)}</td>
                    <td style={{ padding: '14px 18px', color: 'var(--accent)', fontWeight: 800, whiteSpace: 'nowrap' }}>{r.orderTotal ? formatPrice(r.orderTotal) : '—'}</td>
                    <td style={{ padding: '14px 18px', color: 'var(--muted-foreground)', maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.note || '—'}</td>
                    <td style={{ padding: '14px 18px', color: 'var(--muted-foreground)', whiteSpace: 'nowrap', fontSize: 12 }}>{r.createdAt}</td>
                    <td style={{ padding: '14px 18px' }}>
                      <button
                        onClick={() => {
                          if (window.confirm(`Remove ${r.name}'s reservation for ${r.date} at ${to12hr(r.time)}?`)) removeReservation(r.id)
                        }}
                        style={{ background: 'rgba(192,57,43,0.2)', color: '#ff6b5b', border: '1px solid rgba(192,57,43,0.5)', borderRadius: 8, padding: '7px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Registered users */}
        <div style={{ background: 'rgba(15,6,0,0.92)', border: '1px solid var(--border)', borderRadius: 16, overflow: 'hidden', marginTop: 28 }}>
          <div style={{ padding: '24px 28px', borderBottom: '1px solid var(--border)' }}>
            <h2 style={{ fontFamily: 'Playfair Display, serif', fontSize: 22, fontWeight: 700, margin: 0 }}>Registered Users</h2>
            <p style={{ color: 'var(--muted-foreground)', fontSize: 13, margin: '6px 0 0' }}>Customer accounts created through the registration form. Passwords are never displayed.</p>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)', background: 'rgba(30,12,0,0.6)' }}>
                  {['#', 'Full Name', 'Email Address', 'Account Type', 'Action'].map(h => (
                    <th key={h} style={{ padding: '14px 18px', textAlign: 'left', color: 'var(--muted-foreground)', fontWeight: 700, fontSize: 12, letterSpacing: 0.5 }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {registeredUsers.length === 0 ? (
                  <tr><td colSpan={5} style={{ padding: 40, textAlign: 'center', color: 'var(--muted-foreground)' }}>No registered users yet.</td></tr>
                ) : registeredUsers.map((registeredUser, index) => (
                  <tr key={registeredUser.id} style={{ borderBottom: '1px solid var(--border)', background: index % 2 === 0 ? 'transparent' : 'rgba(255,255,255,0.02)' }}>
                    <td style={{ padding: '14px 18px', color: 'var(--muted-foreground)' }}>{index + 1}</td>
                    <td style={{ padding: '14px 18px', fontWeight: 700 }}>{registeredUser.name}</td>
                    <td style={{ padding: '14px 18px', color: 'var(--muted-foreground)' }}>{registeredUser.email}</td>
                    <td style={{ padding: '14px 18px' }}>
                      <span style={{ background: 'rgba(232,168,56,0.12)', border: '1px solid rgba(232,168,56,0.35)', color: 'var(--accent)', borderRadius: 20, padding: '4px 10px', fontSize: 11, fontWeight: 800 }}>CUSTOMER</span>
                    </td>
                    <td style={{ padding: '14px 18px' }}>
                      <button
                        onClick={() => {
                          if (window.confirm(`Remove the registered account for ${registeredUser.email}?`)) removeRegisteredUser(registeredUser.id)
                        }}
                        style={{ background: 'rgba(192,57,43,0.2)', color: '#ff6b5b', border: '1px solid rgba(192,57,43,0.5)', borderRadius: 8, padding: '7px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </BgOverlay>
  )
}

/* ══════════════════════════════════════════════════════
   ROOT
══════════════════════════════════════════════════════ */
export default function App() {
  const [page, setPage] = useState<Page>('home')
  const [user, setUser] = useState<User | null>(null)
  const [reservations, setReservations] = useState<Reservation[]>([])

  // Keep the logged-in user in sync with the Supabase session (survives page refresh)
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setUser(data.session ? toUser(data.session.user) : null))
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session ? toUser(session.user) : null)
    })
    return () => listener.subscription.unsubscribe()
  }, [])

  const loadMyReservations = async (email: string) => {
    const { data } = await supabase
      .from('reservations')
      .select('*')
      .eq('email', email)
      .order('created_at', { ascending: false })
    setReservations((data || []).map(fromRow))
  }

  useEffect(() => {
    if (user?.email) loadMyReservations(user.email)
    else setReservations([])
  }, [user?.email])

  const handleLogin = (u: User) => { setUser(u); setPage('home') }
  const handleLogout = async () => { await supabase.auth.signOut(); setUser(null); setPage('home') }

  const addReservation = async (r: Reservation) => {
    const { error } = await supabase.from('reservations').insert({
      name: r.name,
      email: r.email,
      phone: r.phone,
      date: r.date,
      time: r.time,
      guests: r.guests,
      note: r.note,
      pre_order: r.order ?? [],
      order_total: r.orderTotal ?? 0,
    })
    if (error) { console.error('Could not save reservation:', error); return false }
    await loadMyReservations(r.email)
    return true
  }

  const nav = (p: Page) => {
    if (p === 'reserve' && !user) { setPage('auth'); return }
    setPage(p)
  }

  if (page === 'auth')    return <AuthPage onLogin={handleLogin} onAdmin={() => setPage('admin')} onBack={() => setPage('home')} />
  if (page === 'reserve' && user) return <ReservePage user={user} reservations={reservations} onReserve={addReservation} onBack={() => setPage('home')} />
  if (page === 'admin')   return <AdminPage onBack={() => setPage('home')} />
  return <HomePage user={user} onNav={nav} onLogout={handleLogout} />
}
