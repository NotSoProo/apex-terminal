import { createContext, useContext } from "react";

// What the review's additions share (components/ReviewExtras.jsx): the reviews, your lists, and opening the mistake and
// setup sheets from the review screen, the journal, Review and Quick add. null outside the app's provider.
export const ReviewExtrasCtx = createContext(null);
export const useReviewExtras = () => useContext(ReviewExtrasCtx);
