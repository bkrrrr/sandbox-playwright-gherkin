Feature: Wrong assertion
  The counter says "1 item left", the scenario expects "2 items left".

  Scenario: Counter is off by one
    Given I am signed in as "ada"
    When I add the todo "Buy milk"
    Then the counter should say "2 items left"
    And I should see "Buy milk"
