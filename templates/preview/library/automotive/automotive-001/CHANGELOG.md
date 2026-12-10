# Changelog

All notable changes to the Garage template are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this template follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.8] - 2026-12-09

### Fixed

- US spelling in tire links and values: the booking form now sends the tire job as `tires` (it was `tyres`), the
  Book buttons link to `book.html?service=tires`, and the brakes and tires category is `brakes-tires` in the
  services filter (`services.html?cat=brakes-tires`) and the reviews filter. If your form service or your own
  links use the old names, update them. The helper that reads the shop's local time is now `nowLocal()` (it was
  `nowLondon()`). The pages look and work the same.
- US names in page addresses and form fields: the inspection reminder page is now `inspection.html` (it was
  `mot.html`), and the safety inspection is `inspection` everywhere it was `mot`: `book.html?service=inspection`,
  `services.html?cat=inspection`, `contact.html?topic=inspection`, the price checker's `?inspection=1` add-on and the
  service and reviews filters. The fuel type is `gas` (it was `petrol`, as in `prices.html?fuel=gas`), the license
  plate field and parameter are `plate` (they were `reg`, as in `book.html?plate=2941086`), the reminder form's cell
  number field is `cell` (it was `mobile`) and its date choices are `inspection` and `registration` (they were `test`
  and `reg`), and the contact topic for pickups and loaner cars is `pickup` (it was `collection`). Update your own
  links, bookmarks and form service rules (field names and values) to match. Price checker choices and inspection
  reminders saved in the browser with the old names still load.
- The address is written the US way: 118 Mill Race Rd, Suite 4 (it was Unit 4, Spinners Yard, 118 Mill Race Rd), and
  a current inspection shows "Up to date" (it said "In date").

## [1.0.7] - 2026-11-19

### Fixed

- After you go to another page and press Back, the jobs, plate and way home on the booking page, the inspection
  reminder form and the job and sort boxes on the reviews page now match the summary, result and list the page
  shows.

## [1.0.6] - 2026-11-07

### Changed

- American wording throughout, including US terms for checkboxes, business days, schedules and units.

## [1.0.5] - 2026-11-05

### Changed

- Set in Keene, New Hampshire, with American spelling, US dollars, US phone numbers and local details.
- The MOT feature is now an annual safety inspection on the shop's own suggested schedule: the due date runs a year through the end of the month, the keep-your-date window is the month it's due, and a newly registered vehicle gets a suggested first inspection within 10 days. Booking, reminders and the price checker work as before, and the site says to check New Hampshire's current rules.
- The calendar and closures use US federal holidays, worked out for any year, including observed days. License plates accept any 2 to 8 letters and digits, and phone fields check for US numbers.

## [1.0.4] - 2026-11-05

### Changed

- The guide, README and changelog use American spelling. The template itself is unchanged.

## [1.0.3] - 2026-11-04

### Fixed

- A change you make is kept for the visit when the browser can't save it, for example when its storage is full, instead of going back to the old value.

## [1.0.2] - 2026-10-23

### Fixed

- The booking request, contact form and MOT reminder no longer say the site is a demo and nothing was sent. The
  booking confirmation says Lorna will call within one working day to confirm the time and the fixed price; the
  contact confirmation promises a reply within one working day and shows a reference like BC-7K2Q; a saved MOT
  reminder says when it will be sent (by email or text). `DOCS.md` describes the new wording.

## [1.0.1] - 2026-10-19

### Fixed

- The logo link's accessible name now includes its visible text (WCAG 2.5.3).
- The booking calendar's day buttons' accessible names now start with the date and slots they show (WCAG 2.5.3).

## [1.0.0] - 2026-10-18

### Added

- Initial release: a ten-page site for Bellcrank Motor Works, a fictional independent MOT, servicing and repair garage in Kidderminster: Home, Services, Price checker, Book, MOT reminder, Reviews, About & team, FAQ, Contact & directions and a 404 page.
- Service price checker: MOT, interim, full or major service, petrol, diesel, hybrid or electric, and engine size give a fixed guide price including VAT, an optional £35 MOT add-on, the list of what's included and the time in the workshop. Choices are saved in localStorage (validated on read) and can be set by `?service=`, `?fuel=`, `?engine=` and `?mot=1`.
- Booking request: UK registration plate formatted as you type and validated (current, prefix, suffix and dateless formats, with the age identifier explained), jobs with a running guide total, a drop-off calendar and time slots from tomorrow up to four weeks ahead that skip Sundays, bank holidays and full days, and a choice of leaving the car, waiting in the lounge (short jobs only) or a courtesy car (when one is free that day). `?service=` and `?reg=` prefill it. Demo only: nothing is sent.
- Bank holidays for England and Wales worked out for any year, including substitute days, with an extra closed-days list.
- MOT reminder: the next MOT due date from the last test date (a year less a day) or a new car's registration date (third anniversary), the earliest test that keeps the renewal date, a countdown, a timeline and the reminder date; reminders are saved in localStorage and work in memory when storage is blocked.
- Open-now status in UK time on every page (never a bare "Closed": it says when the workshop opens next), today's hours, a workshop-day gauge, the next free MOT drop-off and upcoming closures. `?at=` previews any UK date and time.
- Filterable services (`?cat=`), reviews with relative dates, rating breakdown, filter and sort, a searchable FAQ with highlighted matches (`?q=`) and a validated contact form.
- SVG artwork: car inspection drawing, brake assembly, tire tread section, MOT calendar, workshop elevation, rating gauge, street map, seven team portraits, favicon and social image.
- Accessible mobile menu, skip link, keyboard-friendly calendar, back-to-top button and scroll reveals that respect reduced motion.
