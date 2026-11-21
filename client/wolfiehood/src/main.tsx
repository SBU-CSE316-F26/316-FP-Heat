import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';

createRoot(document.getElementById('root')!).render(
    <StrictMode>
        <BrowserRouter>
            <main>
                <h1>Wolfiehood</h1>
                <p>Stock research and simulated trading.</p>
            </main>
        </BrowserRouter>
    </StrictMode>
);
