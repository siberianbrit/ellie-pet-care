# Ellie — Pet Care PWA (Visual Prototype)

A responsive React + TypeScript + Vite prototype for a private dog-care app.

## What's included

- Home dashboard with daily care, weight chart and upcoming care
- Medication, Calendar, Care and Profile tabs
- Light / dark appearance toggle
- Demo interactions for marking teeth cleaning, adding a demo weight and entering a demo grooming record
- Responsive layout, iPhone safe-area spacing and a PWA manifest
- Liquid Glass-inspired panels and floating bottom navigation

## Important: prototype only

This version does **not** connect to Firebase and does not persist data. It contains illustrative demo values, including the sample weight chart. No real medication schedule or historical records have been imported. The dog photo is a remote placeholder image and can be replaced with Ellie's photo.

## Run in GitHub Codespaces

1. Create a **private** GitHub repository named `ellie-pet-care`.
2. Upload the contents of this folder to the repository (the files should be at the repository root).
3. Open the repository on GitHub.
4. Select **Code → Codespaces → Create codespace on main**.
5. In the Codespaces terminal, run:

   ```bash
   npm install
   npm run dev
   ```

6. Codespaces will offer to open the forwarded port (Vite usually uses port `5173`). Open it in the browser.

## Build check

```bash
npm run build
```

## Next steps after visual approval

1. Replace the placeholder photo with Ellie's photo.
2. Refine screen layout and labels based on feedback.
3. Add real data models and historical medication entries.
4. Connect Firebase Authentication and Firestore.
5. Add Cloud Functions and push notifications.
6. Deploy to Firebase Hosting and test PWA installation on iPhone.

## Notes

- Keep the repository private.
- Do not commit Firebase service-account keys, private keys or `.env` secrets.
- PWA installation and iOS push notifications require HTTPS in the deployed version. iOS web push also requires the app to be added to the Home Screen and notification permission granted.
