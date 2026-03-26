import { bootstrapApplication } from '@angular/platform-browser';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter, Routes } from '@angular/router';
import { provideAnimations } from '@angular/platform-browser/animations';
import { AppComponent } from './app/app.component';
import { authInterceptor } from './app/core/api/auth.interceptor';
import { AirtableIntegrationComponent } from './app/features/airtable-integration/airtable-integration.component';

const routes: Routes = [
  { path: '', redirectTo: 'airtable-integration', pathMatch: 'full' },
  { path: 'airtable-integration', component: AirtableIntegrationComponent },
];

bootstrapApplication(AppComponent, {
  providers: [
    provideRouter(routes),
    provideHttpClient(withInterceptors([authInterceptor])),
    provideAnimations(),
  ],
}).catch(error => console.error(error));
