"use client";

import { Component, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  fallback: ReactNode;
}

interface State {
  hasError: boolean;
}

/**
 * Minimal error boundary used to wrap the GoogleMap component.
 *
 * Why: when the Google Maps API key is invalid (or any other runtime error
 * happens during map init), the @react-google-maps/api library throws inside
 * React render. Without a boundary this crashes the whole app. We wrap the
 * map so a bad key only takes down the map area — the rest of the UI stays
 * usable.
 */
export class MapsErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: unknown): void {
    console.error("Google Maps runtime error:", error);
  }

  render(): ReactNode {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}
