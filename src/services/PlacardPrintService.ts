import { PlacardFormState, PlacardStylingSettings, PlacardMode } from '../types/placard';
import { WorkspaceSettingsService } from './WorkspaceSettingsService';
import { setPlacardPrintPayload, PlacardPrintPayload } from '../utils/liveFlightsStore';

/**
 * PlacardPrintService
 *
 * Dedicated service for printing strictly the final placard preview.
 * Excludes all surrounding UI: DXB Live Feed, title bars, borders, controls,
 * inputs, floating trays, and navigation elements.
 */
export interface PlacardPrintDiagnostic {
  renderMs: number;
  printRootEmpty: boolean;
  printRootHtmlLength: number;
  userAgent: string;
  devicePixelRatio: number;
  screenSize: string;
  printMediaActive: boolean;
  timedOut: boolean;
}

export class PlacardPrintService {
  private static readonly PRINT_STYLE_ID = 'dxb-placard-print-styles';

  /**
   * Ensure print stylesheet is injected into the document head
   */
  public static ensurePrintStyles(): void {
    if (typeof document === 'undefined') return;
    const existing = document.getElementById(this.PRINT_STYLE_ID);
    if (existing) {
      existing.remove(); // Re-inject with latest styles
    }

    const style = document.createElement('style');
    style.id = this.PRINT_STYLE_ID;
    style.innerHTML = `
      @page {
        size: A4 landscape;
        margin: 0;
        @top-left { content: none; }
        @top-center { content: none; }
        @top-right { content: none; }
        @bottom-left { content: none; }
        @bottom-center { content: none; }
        @bottom-right { content: none; }
      }

      @media print {

        /* Completely collapse all web app UI elements from print flow so they occupy 0px height */
        #root,
        body > *:not(#placard-print-root) {
          display: none !important;
          height: 0 !important;
          min-height: 0 !important;
          max-height: 0 !important;
          overflow: hidden !important;
          visibility: hidden !important;
        }

        html, body {
          background-color: #ffffff !important;
          color: #000000 !important;
          margin: 0 !important;
          padding: 0 !important;
          width: 297mm !important;
          height: auto !important;
          min-height: 0 !important;
          overflow: visible !important;
          zoom: 1 !important;
        }

        /* Multi-page dedicated print root portaled directly to body */
        #placard-print-root {
          display: block !important;
          visibility: visible !important;
          position: relative !important;
          width: 297mm !important;
          height: auto !important;
          margin: 0 !important;
          padding: 0 !important;
          background-color: #ffffff !important;
          z-index: 99999999 !important;
        }

        #placard-print-root * {
          visibility: visible !important;
        }

        .placard-print-sheet {
          display: block !important;
          position: relative !important;
          width: 297mm !important;
          height: 210mm !important;
          min-height: 210mm !important;
          max-height: 210mm !important;
          margin: 0 !important;
          padding: 0 !important;
          background-color: #ffffff !important;
          color: #000000 !important;
          box-shadow: none !important;
          border: none !important;
          box-sizing: border-box !important;
          page-break-inside: avoid !important;
          break-inside: avoid !important;
          page-break-after: always !important;
          break-after: page !important;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
          overflow: hidden !important;
        }

        .placard-print-sheet:last-child {
          page-break-after: auto !important;
          break-after: auto !important;
        }

        /* Rotates page 180° for physical print output alignment without disturbing inner canvas scale */
        .placard-print-rotate-180 {
          transform: rotate(180deg) !important;
          transform-origin: center center !important;
        }

        /* Ensure Emirates red logo and badge backgrounds render in full color */
        .print-force-color {
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
      }
    `;
    document.head.appendChild(style);
  }

  /**
   * Triggers the browser standard print dialog with only the placard visible.
   * Can be invoked from Floating Tools, Departures, Arrivals, or Control Settings.
   */
  public static async printPlacard(
    formOrPayload?: PlacardFormState | PlacardPrintPayload,
    customSettings?: PlacardStylingSettings
  ): Promise<PlacardPrintDiagnostic> {
    if (typeof window === 'undefined') {
      return {
        renderMs: 0,
        printRootEmpty: true,
        printRootHtmlLength: 0,
        userAgent: '',
        devicePixelRatio: 1,
        screenSize: '',
        printMediaActive: false,
        timedOut: true,
      };
    }
    this.ensurePrintStyles();

    const currentStyling = customSettings || WorkspaceSettingsService.loadPlacardStyling();

    let payload: PlacardPrintPayload;
    if (formOrPayload && 'flights' in formOrPayload && Array.isArray((formOrPayload as PlacardFormState).flights)) {
      payload = {
        state: formOrPayload as PlacardFormState,
        settings: currentStyling,
      };
    } else if (formOrPayload && 'state' in formOrPayload) {
      payload = {
        ...(formOrPayload as PlacardPrintPayload),
        settings: (formOrPayload as PlacardPrintPayload).settings || currentStyling,
      };
    } else {
      const savedFlights = WorkspaceSettingsService.loadPlacardLayout();
      payload = {
        state: {
          inboundFlight: '184',
          placardType: 'CONNECTIONS',
          remarks: '',
          flights: savedFlights || [],
        },
        settings: currentStyling,
      };
    }

    setPlacardPrintPayload(payload);

    // Wait for React to render #placard-print-root before opening the print dialog.
    // On some PCs window.print() ran before the print root was ready and produced a blank page.
    const startedAt = Date.now();
    const waitForPrintRoot = (): Promise<{ empty: boolean; htmlLength: number; timedOut: boolean }> =>
      new Promise((resolve) => {
        let timedOut = false;
        const check = () => {
          const root = document.getElementById('placard-print-root');
          const htmlLength = root ? root.innerHTML.trim().length : 0;
          const empty = htmlLength === 0;
          if (!empty) {
            // Give the browser two frames to finish layout and paint.
            requestAnimationFrame(() => requestAnimationFrame(() => resolve({ empty, htmlLength, timedOut })));
            return;
          }
          if (Date.now() - startedAt > 1500) {
            timedOut = true;
            resolve({ empty, htmlLength, timedOut });
            return;
          }
          setTimeout(check, 50);
        };
        check();
      });

    const result = await waitForPrintRoot();
    const diagnostic: PlacardPrintDiagnostic = {
      renderMs: Date.now() - startedAt,
      printRootEmpty: result.empty,
      printRootHtmlLength: result.htmlLength,
      userAgent: navigator.userAgent,
      devicePixelRatio: window.devicePixelRatio || 1,
      screenSize: `${window.screen.width}x${window.screen.height}`,
      printMediaActive: window.matchMedia ? window.matchMedia('print').matches : false,
      timedOut: result.timedOut,
    };

    window.print();
    return diagnostic;
  }
}
