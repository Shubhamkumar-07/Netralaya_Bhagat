from html import escape
import json
from pathlib import Path
import re
import shutil
import subprocess

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / "public"
DIST = ROOT / "dist"
CLIENT = DIST / "client"
PHONE = "+91 94312 68145"
PHONE_2 = "+91 99317 53880"
EMAIL = "bhagatnetralaya@gmail.com"
INSTAGRAM = "https://www.instagram.com/bhagatnetralaya?knvt=ZDNlZDc0MzIxNw=="
FACEBOOK = "https://www.facebook.com/share/1RbqHL9DDJ/"
ADDRESS = "1st Floor, Bhagat Optical Company<br>Gandhi Chowk, Kripa Rampul<br>Munger, Bihar 811201, India"
WHATSAPP = "https://wa.me/919431268145"
MAP = "https://www.google.com/maps/search/?api=1&amp;query=Bhagat+Netralaya+Gandhi+Chowk+Munger"
NAV = [
    ("home", "Home", "/"),
    ("about", "About Us", "/about.html"),
    ("facilities", "Facilities", "/facility.html"),
    ("gallery", "Gallery", "/gallery/"),
    ("contact", "Contact", "/contact/"),
]

def logo():
    return (
        '<a class="brand" href="/" aria-label="Bhagat Netralaya home">'
        '<img class="clinic-brand-mark" src="/assets/clinic-mark.png" width="192" height="175" alt="">'
        '<span>Bhagat<span class="brand-light"> Netralaya</span><small>SUPER SPECIALITY EYE HOSPITAL</small></span></a>'
    )

def navigation(active):
    links = "".join(
        f'<a href="{url}"{(" aria-current=\"page\"" if name == active else "")}>{label}</a>'
        for name, label, url in NAV
    )
    return links

def message_form(identifier, button="Open email draft"):
    return f'''
      <form class="message-form" id="{identifier}">
        <div class="fields">
          <label>Name<input type="text" name="name" maxlength="100" autocomplete="name" required></label>
          <label>Email<input type="email" name="email" maxlength="254" autocomplete="email" required></label>
          <label class="full">Message<textarea name="message" rows="4" maxlength="1500" required></textarea></label>
        </div>
        <button class="button" type="submit" disabled>{button}</button>
        <p class="form-note" role="status">Send your message from your email app.</p><noscript><p><a href="mailto:{EMAIL}">Email the hospital directly</a></p></noscript>
      </form>'''

def patient_buttons():
    return '<button type="button" class="button button-outline" data-patient-open="login">Log in</button><button type="button" class="button" data-patient-open="signup">Sign up</button>'


def patient_appointments_link():
    return '<a class="button button-outline" href="/my-appointments/" data-patient-appointments hidden>My appointments</a>'


def patient_captcha():
    return """<div class="patient-challenge full">
      <label>Enter the five digits in the image<img data-captcha-image width="172" height="55" alt="Five-digit CAPTCHA" hidden>
        <input name="captchaAnswer" inputmode="numeric" pattern="[0-9]{5}" maxlength="5" autocomplete="off" required>
      </label>
      <button type="button" class="button button-outline" data-refresh-captcha>New CAPTCHA</button>
    </div>"""


def patient_profile_fields():
    return """<label>Name<input name="name" autocomplete="name" maxlength="100" required></label>
      <label>Phone number <span class="hint">(optional)</span><input name="phone" type="tel" autocomplete="tel" maxlength="22" placeholder="+91"></label>
      <label>Age<input name="age" type="number" min="0" max="125" inputmode="numeric" required></label>
      <label>Gender<select name="gender" required><option value="">Select gender</option><option>Female</option><option>Male</option><option>Third gender</option><option>Prefer not to say</option></select></label>"""


def patient_google_button():
    return """<button type="button" class="google-signin full" data-google-signin>
      <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
        <path fill="#4285F4" d="M43.61 24.46c0-1.36-.12-2.67-.32-3.93H24v7.44h11.02a9.42 9.42 0 0 1-4.09 6.18v5.14h6.62c3.85-3.55 6.06-8.77 6.06-14.83Z"/>
        <path fill="#34A853" d="M24 44c5.51 0 10.13-1.83 13.51-4.71l-6.62-5.14c-1.83 1.23-4.16 1.96-6.89 1.96-5.32 0-9.83-3.59-11.44-8.42H5.73v5.3A20 20 0 0 0 24 44Z"/>
        <path fill="#FBBC05" d="M12.56 27.69A12.02 12.02 0 0 1 12 24c0-1.28.2-2.52.56-3.69v-5.3H5.73A19.99 19.99 0 0 0 4 24c0 3.23.77 6.28 1.73 8.99l6.83-5.3Z"/>
        <path fill="#EA4335" d="M24 11.89c3 0 5.69 1.03 7.81 3.05l5.86-5.86C34.12 5.78 29.5 4 24 4A20 20 0 0 0 5.73 15.01l6.83 5.3c1.61-4.83 6.12-8.42 11.44-8.42Z"/>
      </svg>
      Continue with Google
    </button>"""


def patient_dialogs():
    dialogs = []
    for mode, title, autocomplete, alternate, alternate_label in (
        ("login", "Log in", "current-password", "signup", "Create an account"),
        ("signup", "Sign up", "new-password", "login", "Back to login"),
    ):
        dialogs.append(f"""<dialog class="patient-dialog" id="patient-{mode}" aria-labelledby="patient-{mode}-title">
          <button class="patient-close" type="button" data-patient-close aria-label="Close">×</button>
          <h2 id="patient-{mode}-title">{title}</h2>
          <form class="fields" data-mode="{mode}">
            {patient_profile_fields() if mode == "signup" else ""}
            <label>Email<input type="email" name="email" autocomplete="email" required></label>
            <label>Password<input type="password" name="password" autocomplete="{autocomplete}" minlength="6" required></label>
            {patient_captcha()}
            <button type="submit" class="button full">{title}</button>
            {patient_google_button()}
          </form>
          <p role="status"></p>
          <button class="patient-switch" type="button" data-patient-open="{alternate}">{alternate_label}</button>
        </dialog>""")
    dialogs.append(f"""<dialog class="patient-dialog" id="patient-details" aria-labelledby="patient-details-title">
      <button class="patient-close" type="button" data-patient-close aria-label="Close">×</button>
      <h2 id="patient-details-title">Complete your profile</h2>
        <form id="patient-profile" class="fields">
          {patient_profile_fields()}
          {patient_captcha()}
          <div class="actions full"><button type="submit" class="button">Save patient profile</button></div>
        </form>
      <p role="status"></p>
    </dialog>""")
    return "".join(dialogs)


def layout(active, title, description, body):
    return f'''<!doctype html>
<html lang="en"><head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="{escape(description)}">
  <meta name="robots" content="noindex, nofollow">
  <title>{escape(title)} | Bhagat Netralaya</title>
  <link rel="icon" type="image/png" sizes="192x192" href="/assets/favicon.png">
  <link rel="apple-touch-icon" href="/assets/favicon.png">
  <link rel="preconnect" href="https://www.gstatic.com" crossorigin>
  <link rel="preconnect" href="https://identitytoolkit.googleapis.com" crossorigin>
  <link rel="modulepreload" href="/assets/patient.js">
  <link rel="modulepreload" href="/assets/appointment-tracking.js">
  <link rel="modulepreload" href="https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js" crossorigin>
  <link rel="modulepreload" href="https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js" crossorigin>
  <link rel="stylesheet" href="/assets/site.css">
  <script src="/assets/site.js" defer></script>
</head><body id="top">
<a class="skip" href="#content">Skip to content</a>
<div class="utility"><div class="wrap utility-row"><span>ISO 9001:2015 certified eye hospital</span><a href="tel:+919431268145">Helpline <strong>{PHONE}</strong></a></div></div>
<header class="site-header"><div class="wrap header-row">
  {logo()}
  <button class="menu-toggle" aria-expanded="false" aria-controls="site-nav" type="button">Menu</button>
  <nav id="site-nav" aria-label="Main navigation"><button class="menu-close" type="button" aria-label="Close menu">×</button>{navigation(active)}<a class="button mobile-book" href="/#appointment">Book an appointment</a><div class="mobile-book">{patient_buttons()}{patient_appointments_link()}</div></nav>
  <div class="desktop-book actions">{patient_buttons()}{patient_appointments_link()}</div>
  <a class="button desktop-book" href="/#appointment">Book an appointment</a>
</div></header>
<main id="content">{body}</main>
{patient_dialogs()}
<footer>
  <div class="wrap footer-grid">
    <div>
      {logo()}<address>{ADDRESS}</address>
      <a href="tel:+919431268145">{PHONE}</a><br>
      <a href="mailto:{EMAIL}">{EMAIL}</a>
      <div class="footer-social-links">
        <a class="instagram-link" href="{INSTAGRAM}" target="_blank" rel="noopener noreferrer" aria-label="Bhagat Netralaya on Instagram">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
            <rect x="3" y="3" width="18" height="18" rx="5" stroke="currentColor" stroke-width="2"/>
            <circle cx="12" cy="12" r="4" stroke="currentColor" stroke-width="2"/>
            <circle cx="17.4" cy="6.6" r="1.2" fill="currentColor"/>
          </svg>
        </a>
        <a class="facebook-link" href="{FACEBOOK}" target="_blank" rel="noopener noreferrer" aria-label="Bhagat Netralaya on Facebook">
          <svg width="32" height="32" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path fill="currentColor" d="M14 22v-8h3l.5-3.5H14V8.3c0-1 .3-1.8 1.8-1.8h1.9V3.3c-.3 0-1.5-.3-2.8-.3C12 3 10 4.8 10 8v2.5H7V14h3v8z"/>
          </svg>
        </a>
      </div>
    </div>
    <div class="footer-nav"><h2>Explore</h2>{navigation("")}<a href="#top">Back to top</a></div>
    <div class="footer-form"><h2>Get in touch</h2>{message_form("footer-contact")}</div>
  </div>
  <div class="wrap footer-end"><span>Bhagat Netralaya · Munger, Bihar</span><a href="/admin-controls" target="_blank" rel="noopener" aria-label="Admin panel (opens in a new tab)">Admin panel</a></div>
</footer>
</body></html>'''

def admin_layout():
    return '''<!doctype html>
<html lang="en"><head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title><!--ADMIN_TITLE--> | Bhagat Netralaya Admin</title>
  <link rel="icon" type="image/png" sizes="192x192" href="/assets/favicon.png">
  <link rel="apple-touch-icon" href="/assets/favicon.png">
  <link rel="stylesheet" href="/assets/site.css">
  <script src="/assets/site.js" defer></script>
</head><body class="admin-site">
<a class="skip" href="#content">Skip to content</a>
<header class="admin-header"><div class="wrap admin-header-inner">
  <span class="brand"><img class="clinic-brand-mark" src="/assets/clinic-mark.png" width="192" height="175" alt=""><span>Bhagat Netralaya<small>Administration</small></span></span>
  <!--ADMIN_NAV-->
</div></header>
<main id="content" class="section"><div class="wrap admin-content"><h1><!--ADMIN_TITLE--></h1><!--ADMIN_CONTENT--></div></main>
</body></html>'''

def page_hero(label, title, intro):
    return f'''<section class="page-hero"><div class="wrap">
    <p class="breadcrumb"><a href="/">Home</a><span aria-hidden="true">/</span>{label}</p>
    <h1>{title}</h1><p>{intro}</p></div></section>'''

def visit_details():
    return f'''
    <div class="visit-grid">
      <div class="visit-item"><span class="visit-icon" aria-hidden="true">◷</span><div><h3>Opening hours</h3><p>Mon–Sat · 9:30 am–6:00 pm<br>Sunday by appointment only</p></div></div>
      <div class="visit-item"><span class="visit-icon" aria-hidden="true">☎</span><div><h3>Call the hospital</h3><p><a href="tel:+919431268145">{PHONE}</a><br><a href="tel:+919931753880">{PHONE_2}</a></p></div></div>
      <div class="visit-item"><span class="visit-icon" aria-hidden="true">✉</span><div><h3>Chat with us</h3><p><a href="{WHATSAPP}" target="_blank" rel="noopener">Open WhatsApp</a><br><a href="mailto:{EMAIL}">{EMAIL}</a></p></div></div>
      <div class="visit-item"><span class="visit-icon" aria-hidden="true">⌖</span><div><h3>Find us in Munger</h3><p>Gandhi Chowk, Kripa Rampul<br><a href="{MAP}" target="_blank" rel="noopener">Get directions</a></p></div></div>
    </div>'''

SERVICES = [
    ("Cataract surgery", "Cataract assessment, phacoemulsification and intraocular lens implantation, including foldable lenses."),
    ("Glaucoma care", "Glaucoma screening and surgery, with visual field testing and Carl Zeiss YAG laser facilities."),
    ("Medical retina", "Retinal evaluation and consultation, including for patients with diabetes or high blood pressure."),
    ("Children’s eye care", "Eye examinations and consultations for children, with paediatric ophthalmology and squint surgery."),
    ("Cornea and uvea", "Specialist clinics for corneal and uveal conditions, alongside care for complex eye problems."),
    ("Vision and optical care", "Computerised eye testing, prescriptions for glasses, a contact lens clinic and an optical store."),
]

FACILITY_PHOTOS = [
    ("facility-cataract.jpg", "Illustration of an ophthalmic microscope above a prepared operating table"),
    ("facility-glaucoma.jpg", "Illustration of a visual field test using a bowl-shaped perimeter"),
    ("facility-retina.jpg", "Illustration of a retinal camera and a fundus image on a monitor"),
    ("facility-children.jpg", "Illustration of a child trying a trial spectacle frame during an eye exam"),
    ("facility-cornea.jpg", "Illustration of a clinician examining the front of an eye with a slit lamp"),
    ("facility-optical.jpg", "Illustration of prescription eyeglass frames on an optical dispensing counter"),
]

def service_cards(count, photos=False):
    cards = []
    for index, (title, copy) in enumerate(SERVICES[:count]):
        image = ""
        if photos:
            filename, alt = FACILITY_PHOTOS[index]
            image = f'<img class="facility-photo" src="/assets/{filename}" alt="{alt}" loading="lazy" decoding="async" width="960" height="540">'
        cards.append(f'<article class="service-card">{image}<h3>{title}</h3><p>{copy}</p></article>')
    return "".join(cards)

def photo_viewer():
    return '''<dialog class="photo-viewer" aria-label="Hospital gallery photo">
      <button class="photo-close" type="button" aria-label="Close photo">×</button>
      <img alt="">
      <div class="photo-controls"><button type="button" data-photo-step="-1">Previous</button><output aria-live="polite"></output><button type="button" data-photo-step="1">Next</button></div>
    </dialog>'''

APPOINTMENT_SLOTS = [
    f"{start} – {end}"
    for start, end in zip(
        ["10:00 am", "11:00 am", "12:00 pm", "1:00 pm", "2:00 pm", "3:00 pm", "4:00 pm", "5:00 pm"],
        ["11:00 am", "12:00 pm", "1:00 pm", "2:00 pm", "3:00 pm", "4:00 pm", "5:00 pm", "6:00 pm"],
    )
]

def appointment():
    slots = "".join(f"<option>{slot}</option>" for slot in APPOINTMENT_SLOTS)
    return f'''<section class="section appointment-section" id="appointment"><div class="wrap booking-grid">
      <div class="booking-aside"><p class="eyebrow">Plan your visit</p><h2>Request an appointment</h2>
        <p>Choose a date and time and prepare a request for the hospital. The clinic will confirm availability directly.</p>
        <a class="button button-outline" href="tel:+919431268145">Call {PHONE}</a>
      </div>
      <div class="booking-forms">
      <div id="booking-sign-in" class="appointment-form">
        <p>Sign in or create an account to request an appointment.</p>
        <div class="actions">{patient_buttons()}</div>
      </div>
      <div class="booking-account">
        <button type="button" class="button button-outline booking-signout" data-patient-signout hidden>Sign out</button>
        <button type="button" class="button" data-patient-open="details" hidden>Complete profile</button>
      </div>
      <p data-booking-auth-status role="status"></p>
      <form id="appointment-form" class="appointment-form" hidden><div class="fields">
        <label class="full">Patient name<input name="name" autocomplete="name" maxlength="100" required></label>
        <label>Age in years<input name="age" inputmode="numeric" type="number" min="0" max="125" required></label>
        <label>Gender<select name="gender" required><option value="">Select gender</option><option>Male</option><option>Female</option><option>Third gender</option></select></label>
        <label class="full">Phone number<input name="phone" type="tel" autocomplete="tel" maxlength="22" required></label>
        <label>Preferred date<select name="date" required><option value="">Select date</option></select></label>
        <label>Preferred time<select name="time" required><option value="">Select time</option>{slots}</select></label>
        <label class="full">Main concern <span class="hint">(optional)</span><textarea name="concern" rows="3" maxlength="1200"></textarea></label>
      </div>
      <button type="submit" class="button" disabled>Review appointment request</button>
      <p class="form-note">Pay at the clinic during your visit.</p><noscript><p>Call the hospital to request an appointment.</p></noscript>
        <div class="booking-contact">
          <a class="booking-whatsapp" href="{WHATSAPP}" target="_blank" rel="noopener noreferrer" aria-label="Contact the clinic on WhatsApp">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M12 2a10 10 0 0 0-8.66 15L2 22l5.14-1.28A10 10 0 1 0 12 2Zm0 18a8 8 0 0 1-4.07-1.11l-.36-.22-2.75.7.73-2.66-.24-.38A8 8 0 1 1 12 20Zm4.45-5.86c-.24-.12-1.42-.7-1.64-.78s-.38-.12-.54.12-.62.78-.76.93-.28.18-.52.06c-1.38-.69-2.28-1.22-3.18-2.78-.24-.42.24-.39.69-1.3a.45.45 0 0 0-.02-.43c-.06-.12-.54-1.3-.74-1.78-.19-.47-.39-.41-.54-.42h-.46c-.16 0-.42.06-.64.3-.22.24-.84.82-.84 2s.86 2.31.98 2.47c.12.16 1.69 2.58 4.1 3.62.57.25 1.02.4 1.37.51.58.18 1.1.16 1.52.1.46-.07 1.42-.58 1.62-1.14.2-.56.2-1.04.14-1.14-.06-.1-.22-.16-.46-.28Z"/></svg>
          </a>
        </div>
      </form>
      <div id="booking-tracker" class="booking-tracker" hidden>
        <span class="booking-hourglass" aria-hidden="true" hidden>⌛</span><div>
          <strong data-booking-message role="status"></strong><p data-booking-reference></p>
          <a href="/my-appointments/">My appointments</a>
        </div>
      </div>
      <dialog id="appointment-review" class="appointment-review" aria-labelledby="review-title">
        <button class="patient-close" type="button" id="close-appointment-review" aria-label="Close review">×</button>
        <h2 id="review-title">Your appointment request</h2><p>Review your details and enter the CAPTCHA to send your request.</p>
        <label>Request preview<textarea readonly rows="8"></textarea></label>
        <label><span id="appointment-captcha-prompt">CAPTCHA</span><img id="appointment-captcha-image" alt="Five-digit CAPTCHA" width="172" height="55" hidden><input name="captchaAnswer" inputmode="numeric" autocomplete="off" pattern="[0-9]{{5}}" maxlength="5" required disabled></label>
        <div class="actions"><button type="button" class="button" id="send-appointment">Send request to clinic</button><button type="button" class="button button-outline" id="copy-request">Copy request</button></div>
        <p class="form-note" role="status"></p>
      </dialog></div>
    </div></section>'''

def home():
    return f'''
    <section class="hero"><div class="wrap hero-layout"><div class="hero-copy">
      <p class="eyebrow">Eye hospital in Munger, Bihar</p>
      <h1>Specialist eye care,<br><em>close to home.</em></h1>
      <p class="hero-punchline">OUR MISSION YOUR VISION.</p>
      <p>From eye examinations to advanced surgery, Bhagat Netralaya brings accessible, affordable vision care to Munger.</p>
      <div class="actions"><a class="button" href="#appointment">Book an appointment</a><a class="button button-outline" href="/facility.html">Explore services</a></div>
    </div><!--HERO_VIDEO--></div></section>
    <section class="essentials" aria-label="Hospital information"><div class="wrap">{visit_details()}</div></section>
    <section class="section"><div class="wrap">
      <div class="section-heading"><div><p class="eyebrow">Services and facilities</p><h2>Care for every stage of life</h2></div><a class="text-link" href="/facility.html">View all services</a></div>
      <div class="services-grid">{service_cards(6, photos=True)}</div>
    </div></section>
    <section class="section muted"><div class="wrap split">
      <img class="feature-photo" src="/assets/g5.jpg" decoding="async" alt="Eye examination equipment at Bhagat Netralaya">
      <div><p class="eyebrow">About Bhagat Netralaya</p><h2>Care built around patients</h2><p>Bhagat Netralaya grew out of Bhagat Optical Company’s long history in Munger. Experienced eye doctors and trained support staff provide specialist care, with operating theatres, in-house testing and a comfortable waiting area.</p><div class="stats"><div><strong data-booking-total>50,000</strong><span>Patients served</span></div><div><strong>18</strong><span>Specialities</span></div><div><strong>5</strong><span>Doctors</span></div></div><a class="text-link" href="/about.html">Learn about the hospital</a></div>
    </div></section>
    {appointment()}
    <section class="section"><div class="wrap"><div class="section-heading"><div><p class="eyebrow">Gallery</p><h2>A look inside the hospital</h2></div><a class="text-link" href="/gallery/">View the full gallery</a></div>
    <div class="gallery-grid home-gallery"><!--GALLERY_HOME--></div>{photo_viewer()}</div></section>
    '''

def about():
    return page_hero("About Us", "Eye care with patients at the centre", "Meet Bhagat Netralaya, a super speciality eye hospital in Munger, Bihar.") + f'''
    <section class="section"><div class="wrap split">
      <img class="feature-photo" src="/assets/img2.jpg" decoding="async" alt="Bhagat Netralaya hospital facilities">
      <div><p class="eyebrow">Our mission</p><h2>Specialist care and clear advice</h2><p>Bhagat Netralaya combines specialised eye care with honest clinical opinions and modern equipment. The team helps patients understand their options, from routine eye examinations and vision testing to cataract surgery, medical retina care and glaucoma screening.</p><p>Bhagat Optical Company has served Munger for more than 50 years. The hospital builds on that experience with affordable treatment, a trained clinical team and ongoing feedback from patients.</p><a class="button" href="/facility.html">Explore our facilities</a></div>
    </div></section>
    <section class="section muted"><div class="wrap"><h2>Designed for a comfortable visit</h2><div class="services-grid">
      <article class="service-card"><h3>Clinical facilities</h3><p>Operating theatres, in-house testing, pathology, blood pressure and blood sugar monitoring.</p></article>
      <article class="service-card"><h3>Patient amenities</h3><p>Waiting area, washrooms, filtered drinking water, Wi‑Fi and card payments.</p></article>
      <article class="service-card"><h3>Staff support</h3><p>Trained nursing and ward staff, plus appointments, eye testing, optical and medicine services available by phone.</p></article>
    </div></div></section>
    <section class="section"><div class="wrap">
      <div><p class="eyebrow">Eye health video</p><h2>Everyday habits for healthier eyes</h2><p>Watch the hospital’s recommended eye-care video in Hindi.</p><a class="text-link" href="https://www.youtube.com/watch?v=2r8_Nzguvbs" target="_blank" rel="noopener">Watch on YouTube</a></div>
    </div></section>'''

def default_surgery_video():
    settings = json.loads((ROOT / "surgery-video.json").read_text(encoding="utf-8"))
    youtube_id = settings["youtube_id"].strip()
    title = settings["title"].strip() or "Eye surgery video"
    if youtube_id:
        if not re.fullmatch(r"[A-Za-z0-9_-]{11}", youtube_id):
            raise ValueError("Use the 11-character YouTube video ID in surgery-video.json.")
        return {"source": "youtube", "youtubeId": youtube_id, "title": title}
    if (PUBLIC / "assets/surgery.mp4").is_file():
        return {"source": "asset", "title": title}
    return None

def facilities():
    return page_hero("Facilities", "Eye care services and facilities", "Explore examinations, specialist clinics, surgery and optical services at Bhagat Netralaya.") + f'''
    <section class="section"><div class="wrap"><div class="services-grid">{service_cards(6, photos=True)}</div></div></section>
    <section class="section muted"><div class="wrap split split-top"><div><p class="eyebrow">Diagnostics and treatment</p><h2>Additional services</h2><p>Call the hospital to ask which services are available for your visit.</p><a class="button" href="/#appointment">Book an appointment</a></div><ul class="check-list">
      <li>Testing and consultation for cataracts and glaucoma</li><li>Visual field testing and YAG laser facilities</li><li>Oculoplasty and artificial eye prostheses</li><li>Critical and complex eye care</li><li>Clinical research</li><li>In-house pathology, blood pressure and blood sugar checks</li><li>Appointments, eye testing, optical and medicine services by phone</li>
    </ul></div></section>
    <section class="section"><div class="wrap"><h2>Eye health resources</h2><p>Find the hospital’s Hindi eye-care video on the About page.</p><a class="text-link" href="/about.html">Explore eye-care resources</a></div></section>'''

def gallery():
    return page_hero("Gallery", "Hospital photo gallery", "See photos of Bhagat Netralaya and its facilities.") + f'''
    <section class="section"><div class="wrap"><!--GALLERY_MAIN-->{photo_viewer()}</div></section>'''

def contact():
    return page_hero("Contact", "Contact Bhagat Netralaya", "Call, message or visit the hospital in Munger. Sunday visits are by appointment.") + f'''
    <section class="section"><div class="wrap contact-grid">
      <div class="contact-details">
        <p class="eyebrow">Visit the hospital</p><h2>Gandhi Chowk, Munger</h2><address>{ADDRESS}</address>
        <p>Monday–Saturday · 9:30 am–6:00 pm<br>Sunday by appointment only</p>
        <p><a href="tel:+919431268145">{PHONE}</a> · <a href="tel:+919931753880">{PHONE_2}</a><br><a href="mailto:{EMAIL}">{EMAIL}</a></p>
        <div class="actions"><a class="button" href="{MAP}" target="_blank" rel="noopener">Get directions</a><a class="button button-outline" href="{WHATSAPP}" target="_blank" rel="noopener">Open WhatsApp</a></div>
      </div>
      <div class="contact-panel"><h2>Send a message</h2>{message_form("main-contact")}</div>
    </div></section>'''

def login():
    return page_hero("Staff login", "Staff login", "Sign in to manage appointments and gallery photos.") + f'''
    <section class="section"><div class="wrap"><a class="button" href="/admin-controls">Open admin controls</a></div></section>'''

def my_appointments():
    return f'''<section class="section"><div class="wrap patient-history" id="patient-history">
      <h1>My appointments</h1>
      <p role="status">Checking your sign-in…</p>
      <div class="actions" data-history-sign-in hidden>{patient_buttons()}</div>
      <div class="actions" data-history-account hidden><a class="button" href="/#appointment">Request an appointment</a><button type="button" class="button button-outline" data-patient-signout hidden>Sign out</button></div>
      <ul class="appointment-history" hidden></ul>
    </div></section>'''


PAGES = [
    ("home", "index.html", "Eye Hospital in Munger", "Specialist eye care, hospital information and appointment requests in Munger, Bihar.", home),
    ("about", "about.html", "About Us", "Learn about Bhagat Netralaya in Munger, Bihar.", about),
    ("facilities", "facility.html", "Facilities and Services", "Explore Bhagat Netralaya’s eye care facilities and services.", facilities),
    ("gallery", "gallery/index.html", "Photo Gallery", "See photographs of Bhagat Netralaya’s hospital and facilities.", gallery),
    ("contact", "contact/index.html", "Contact", "Find opening hours, phone numbers and directions to Bhagat Netralaya.", contact),
    ("login", "login/index.html", "Staff Login", "Staff login availability.", login),
    ("my-appointments", "my-appointments/index.html", "My appointments", "Track your requests and appointment confirmations.", my_appointments),
]
def build_worker(gallery_pages):
    gallery_directory = PUBLIC / "gallery-originals"
    pictures = [path for path in gallery_directory.iterdir() if re.fullmatch(r"img\d+\.jpe?g", path.name)]
    pictures.sort(key=lambda path: int(path.stem.removeprefix("img")))
    catalog = [{"id": f"original-{picture.name}", "file": picture.name} for picture in pictures]
    home_ids = [f"original-img{number}.jpg" for number in (14, 1, 6, 3, 11, 9)]
    entrypoint = (ROOT / "worker/index.mjs").read_text(encoding="utf-8")
    server = DIST / "server"
    server.mkdir(exist_ok=True, parents=True)
    (server / "index.js").write_text(
        'import { createAppointmentPdf } from "./worker/appointment-pdf.mjs";\n'
        f"const FACILITY_NAMES = {json.dumps([name for name, _ in SERVICES])};\n"
        f"const ORIGINAL_PHOTOS = {json.dumps(catalog, indent=2)};\n"
        f"const HOME_PHOTO_IDS = {json.dumps(home_ids)};\n"
        f"const APPOINTMENT_SLOTS = {json.dumps(APPOINTMENT_SLOTS)};\n"
        f"const ADMIN_PAGE = {json.dumps(admin_layout())};\n"
        f"const GALLERY_PAGES = {json.dumps(gallery_pages)};\n"
        f"const DEFAULT_SURGERY_VIDEO = {json.dumps(default_surgery_video())};\n\n"
        + (ROOT / "worker/surgery-video.mjs").read_text(encoding="utf-8")
        + "\n\n"
        + (ROOT / "worker/admin.mjs").read_text(encoding="utf-8")
        + "\n\n"
        + (ROOT / "worker/appointment-storage.mjs").read_text(encoding="utf-8")
        + "\n\n"
        + (ROOT / "worker/patient.mjs").read_text(encoding="utf-8")
        + "\n\n" + entrypoint,
        encoding="utf-8",
    )
    subprocess.run(["node", "scripts/bundle-worker.mjs"], cwd=ROOT, check=True)
    wrangler = {
        "name": "bhagat-netralaya",
        "main": "index.js",
        "compatibility_date": "2026-05-15",
        "assets": {
            "directory": "../client",
            "binding": "ASSETS",
            "run_worker_first": True,
            "html_handling": "none",
        },
        "r2_buckets": [{"binding": "BUCKET", "bucket_name": "site-creator-r2"}],
    }
    (server / "wrangler.json").write_text(json.dumps(wrangler, indent=2) + "\n", encoding="utf-8")

if CLIENT.exists():
    shutil.rmtree(CLIENT)
shutil.copytree(PUBLIC, CLIENT)
gallery_pages = {}
for active, path, title, description, body in PAGES:
    page = layout(active, title, description, body())
    # Keep dynamic pages out of the asset router so the Worker handles them.
    if active in ("home", "gallery"):
        gallery_pages[active] = page
    else:
        output = CLIENT / path
        output.parent.mkdir(exist_ok=True, parents=True)
        output.write_text(page, encoding="utf-8")
build_worker(gallery_pages)
