# Beta surveys (Tally)

Two short forms for beta testers. Both are anonymous by default; the e-mail field is optional.

In Tally, add a **hidden field** `email` to each form, so the invitation e-mail can pre-fill it:
`https://tally.so/r/<form-id>?email=<tester e-mail>`.

The app opens the forms itself (see "Surveys" in [beta.md](beta.md)) with `?source=app&version=<app version>`: add
the **hidden fields** `source` and `version` to each form to see which answers come from the app, and from which
version.

The forms live in the Tally workspace "My workspace".

## 1. Day 1: astonishment report

Send the day after the tester starts using the app (in practice: the day after the invitation).

Title: **Your first day with SkitchCraft** — <https://tally.so/r/yXYrzW>
Intro: *About three minutes. We want your first impressions while they are fresh.*

| # | Question | Tally block | Required |
| --- | --- | --- | --- |
| 1 | What did you do first with SkitchCraft? | Short answer | yes |
| 2 | What surprised you in a good way? A "wow" moment, even a small one. | Long answer | yes |
| 3 | What surprised you in a bad way, or confused you? | Long answer | no |
| 4 | How did this first day feel? | Multiple choice: Amazed / Pleased / Neutral / Disappointed / Frustrated | yes |
| 5 | How familiar are you with Skitch? | Multiple choice: Never heard of it / Heard of it, never used it / Used it a little / Used it a lot | yes |
| 6 | Do you still use Skitch? * | Multiple choice: Yes, often / Yes, sometimes / No, I stopped | yes |
| 7 | How similar do SkitchCraft and Skitch feel? * | Scale 1 (Not similar at all) to 5 (Almost the same) | yes |
| 8 | What feels the same, and what feels different? * | Long answer | no |
| 9 | Which system do you use? | Multiple choice: macOS / Windows / Linux | yes |
| 10 | Your e-mail, if we may answer you | Email (pre-filled from the hidden field) | no |

\* Shown only when question 5 is "Used it a little" or "Used it a lot".

Thank-you page: *Thank you! You can also send feedback at any time from the app: Help ▸ Send Feedback…*

## 2. Week 1: feedback report

Send about one week after the invitation.

Title: **One week with SkitchCraft** — <https://tally.so/r/5XxoVb>
Intro: *Five questions, about three minutes. Your answers decide what we build next.*

| # | Question | Tally block | Required |
| --- | --- | --- | --- |
| 1 | How often did you use SkitchCraft this week? | Multiple choice: Not at all / Once / A few times / Every day | yes |
| 2 | What did you use it for? | Long answer | yes |
| 3 | What was the most frustrating moment? | Long answer | no |
| 4 | How would you feel if you could no longer use SkitchCraft? | Multiple choice: Very disappointed / Somewhat disappointed / Not disappointed | yes |
| 5 | What would make you recommend it to a colleague? | Long answer | no |
| 6 | Your e-mail, if we may answer you | Email (pre-filled from the hidden field) | no |

Reading question 4: over 40 % "Very disappointed" is a strong sign that the product fits a real need.

Thank-you page: *Thank you for helping shape SkitchCraft!*
