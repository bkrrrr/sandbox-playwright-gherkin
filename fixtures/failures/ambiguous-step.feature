Feature: Ambiguous step
  "I sign out" matches both 'I sign out' and 'I sign {word}' in failures/steps.js.

  Scenario: Sign out
    Given I am signed in as "ada"
    When I sign out
    Then I should see "Sign in to Listo"
