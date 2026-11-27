Feature: Timeout
  Listo has no "Save" button: the click waits 1 second, then fails.

  Scenario: Press a button that is not there
    Given I am signed in as "ada"
    When I press "Save"
    Then I should see "Saved"
