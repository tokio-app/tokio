import { createContext, useContext } from "react";

// Whether the window has been out of sight long enough to unload what costs
// the most to draw. Layout provides it (useWindowRest).
export const RestingContext = createContext(false);

export const useResting = () => useContext(RestingContext);
